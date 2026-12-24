// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint32, euint64, externalEuint32, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @dev Optional on the token. Zama's confidential USDC has it.
interface IBlocklist {
    function isBlocked(address account) external view returns (bool);
}

/// @title Passhat - a hardship fund where nobody can tell who asked for help
/// @notice Once a round, each member hands in one envelope holding two encrypted numbers: what they give and what
/// they ask for. Either can be zero. The contract works out the payouts on ciphertext and sends every member who
/// handed in an envelope an encrypted transfer, so a giver, an asker and a bystander leave the same public trace.
///
/// @dev Rules
///  - Asks are whole tokens, cut to `maxAsk` and to what the member has left for the season.
///  - If the hat covers every ask, each is paid in full. If not, there is one encrypted ceiling L, the highest whole
///    number for which the sum of min(ask, L) fits in the hat, and each member gets min(ask, L). Small asks are met
///    first, and asking for more than you need can never bring you closer to what you need.
///  - L is found by binary search on ciphertext, a few bits per transaction. It is never decrypted.
///  - There is no owner. Members and terms are fixed at creation, and no one can withdraw the hat.
///  - If the token's operator blocks a member, that member is skipped and the money stays in the hat. Otherwise one
///    refused transfer would stop the round for everyone.
contract Passhat is ZamaMultiChainConfig, ReentrancyGuard {
    enum Phase {
        Open, // taking envelopes
        Leveling, // searching for the ceiling
        Paying, // sending one transfer per envelope
        Sharing, // the members voted to close: sending equal shares
        Closed
    }

    struct Terms {
        uint32 maxAsk; // whole tokens per member per round
        uint32 seasonCap; // whole tokens per member per season
        uint16 roundsPerSeason;
        uint8 quorum; // envelopes needed before a round can be worked out
        uint32 roundLength; // seconds
    }

    struct Envelope {
        address member;
        euint64 give; // what really moved, in base units: zero if the member did not have it
        euint32 ask; // after the public limits, in whole tokens
        euint64 paid;
    }

    uint256 public constant MIN_MEMBERS = 3;
    uint256 public constant MAX_MEMBERS = 16;
    uint32 public constant MAX_ASK = 1023;
    /// @notice After this long without a quorum, the envelopes of the round can be sent back.
    uint256 public constant GRACE = 7 days;
    /// @notice A report never covers fewer finished rounds than this.
    uint256 public constant REPORT_ROUNDS = 3;
    uint256 private constant BITS_PER_STEP = 2;
    uint256 private constant PAYMENTS_PER_STEP = 4;

    IERC7984 public immutable token;
    uint64 public immutable unit;
    string public name;
    Terms private _terms;
    address[] private _members;
    mapping(address => bool) public isMember;

    Phase public phase;
    /// @notice The open round is being sent back instead of paid out.
    bool public returning;
    uint256 public round = 1;
    uint256 public closesAt;
    /// @notice Finished rounds, not counting the ones sent back.
    uint256 public settledRounds;
    mapping(uint256 round => Envelope[]) private _envelopes;
    mapping(uint256 round => mapping(address => uint256)) private _place; // index + 1

    euint64 private _hat;
    euint32 private _hatUnits;
    euint32 private _level;
    uint8 private _bit; // bits left to search
    uint256 private _cursor;
    euint64 private _share;

    mapping(address => euint32) private _drawn;
    mapping(address => uint256) private _drawnSeason;

    // Running totals, and the same totals as they stood when the last round finished.
    euint64 private _givenTotal;
    euint64 private _paidTotal;
    euint64 private _givenSettled;
    euint64 private _paidSettled;

    /// @notice The rounds covered by the latest report asked for, and by the latest one proven.
    uint256 public reportAskedAt;
    uint256 public reportedAt;
    euint64 private _reportGiven;
    euint64 private _reportPaid;
    uint64 public reportedGiven;
    uint64 public reportedPaid;

    uint256 public closeVotes;
    mapping(address => bool) public votedToClose;

    event RoundOpened(uint256 indexed round, uint256 closesAt);
    event EnvelopeHanded(uint256 indexed round, address indexed member);
    event Donated(address indexed from);
    event RoundClosed(uint256 indexed round, uint256 envelopes);
    event RoundSettled(uint256 indexed round);
    event RoundReturned(uint256 indexed round);
    /// @notice The token refuses this member, so nothing was sent. What they would have got stays in the hat.
    event PaymentSkipped(uint256 indexed round, address indexed member);
    event ReportAsked(uint256 indexed rounds, euint64 given, euint64 paid);
    event ReportPublished(uint256 indexed rounds, uint64 given, uint64 paid);
    event CloseVote(address indexed member, uint256 votes);
    event FundClosed();

    error BadTerms();
    error BadMember(address member);
    error NotMember();
    error WrongPhase(Phase phase);
    error AlreadyHanded();
    error AlreadyVoted();
    error RoundOver();
    error NotYet();
    error QuorumReached();
    /// @notice Shield some tokens first. Otherwise everyone could see that you had nothing to give.
    error NeverHeldToken();
    error ReportTooSoon();
    error NoReport();

    modifier onlyMember() {
        if (!isMember[msg.sender]) revert NotMember();
        _;
    }

    constructor(IERC7984 token_, string memory name_, address[] memory members_, Terms memory terms_) {
        if (
            members_.length < MIN_MEMBERS || members_.length > MAX_MEMBERS || terms_.quorum < MIN_MEMBERS
                || terms_.quorum > members_.length || terms_.maxAsk == 0 || terms_.maxAsk > MAX_ASK
                || terms_.seasonCap < terms_.maxAsk || terms_.roundsPerSeason == 0 || terms_.roundLength < 1 minutes
        ) revert BadTerms();
        for (uint256 i; i < members_.length; ++i) {
            address m = members_[i];
            if (m == address(0) || m == address(this) || isMember[m]) revert BadMember(m);
            isMember[m] = true;
        }
        token = token_;
        unit = uint64(10 ** token_.decimals());
        name = name_;
        _members = members_;
        _terms = terms_;
        _hat = _keep(FHE.asEuint64(0));
        _givenTotal = _hat;
        _paidTotal = _hat;
        closesAt = block.timestamp + terms_.roundLength;
        emit RoundOpened(1, closesAt);
    }

    // ---------------------------------------------------------------- members

    /// @notice Hand in this round's envelope. Needs this contract as an operator on the token, whatever is inside, so
    /// that the approval does not give a giver away.
    /// @param give encrypted base units. If you do not hold that much, zero moves; decrypt your envelope to check.
    /// @param ask encrypted whole tokens
    function handIn(
        externalEuint64 give,
        externalEuint32 ask,
        bytes calldata proof
    ) external onlyMember nonReentrant {
        _expect(Phase.Open);
        Envelope[] storage envelopes = _envelopes[round];
        if (_place[round][msg.sender] != 0) revert AlreadyHanded();
        if (block.timestamp >= closesAt && envelopes.length >= _terms.quorum) revert RoundOver();
        if (euint64.unwrap(token.confidentialBalanceOf(msg.sender)) == 0) revert NeverHeldToken();

        euint64 given = _pull(FHE.fromExternal(give, proof));
        euint32 asked = FHE.min(FHE.fromExternal(ask, proof), _terms.maxAsk);
        asked = _keep(FHE.min(asked, FHE.sub(_terms.seasonCap, _drawnThisSeason(msg.sender))));
        FHE.allow(asked, msg.sender);

        envelopes.push(Envelope(msg.sender, given, asked, euint64.wrap(0)));
        _place[round][msg.sender] = envelopes.length;
        emit EnvelopeHanded(round, msg.sender);
    }

    /// @notice Anyone can add an encrypted amount to the hat.
    function donate(externalEuint64 give, bytes calldata proof) external nonReentrant {
        _expect(Phase.Open);
        _pull(FHE.fromExternal(give, proof));
        emit Donated(msg.sender);
    }

    /// @notice Once more than half the members have voted, the hat is split equally when the current round ends.
    function voteToClose() external onlyMember {
        if (phase >= Phase.Sharing) revert WrongPhase(phase);
        if (votedToClose[msg.sender]) revert AlreadyVoted();
        votedToClose[msg.sender] = true;
        emit CloseVote(msg.sender, ++closeVotes);
    }

    // ------------------------------------------------------- anyone, no trust

    /// @notice Does the next piece of work: close the round, search for the ceiling, or send payments. Anyone can call.
    function advance() external nonReentrant {
        if (phase == Phase.Open) _closeRound();
        else if (phase == Phase.Leveling) _search();
        else if (phase == Phase.Paying) _pay();
        else if (phase == Phase.Sharing) _payShares();
        else revert WrongPhase(phase);
    }

    /// @notice If the quorum is still missing a week after the deadline, send every envelope back.
    function returnEnvelopes() external nonReentrant {
        _expect(Phase.Open);
        if (_envelopes[round].length >= _terms.quorum) revert QuorumReached();
        if (block.timestamp < closesAt + GRACE) revert NotYet();
        returning = true;
        phase = Phase.Paying;
        _cursor = 0;
        if (_envelopes[round].length == 0) _finishRound();
    }

    /// @notice Make two totals public: everything given and everything paid out, up to the last finished round.
    /// Each report covers at least `REPORT_ROUNDS` new rounds, so it never isolates one.
    function askReport() external {
        if (settledRounds < reportAskedAt + REPORT_ROUNDS) revert ReportTooSoon();
        reportAskedAt = settledRounds;
        _reportGiven = FHE.makePubliclyDecryptable(_givenSettled);
        _reportPaid = FHE.makePubliclyDecryptable(_paidSettled);
        emit ReportAsked(settledRounds, _reportGiven, _reportPaid);
    }

    /// @notice Store the totals, checked against the signatures of Zama's key management network.
    function publishReport(uint64 given, uint64 paid, bytes calldata proof) external {
        if (reportAskedAt == reportedAt) revert NoReport();
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(_reportGiven);
        handles[1] = FHE.toBytes32(_reportPaid);
        FHE.checkSignatures(handles, abi.encode(given, paid), proof);
        reportedAt = reportAskedAt;
        (reportedGiven, reportedPaid) = (given, paid);
        emit ReportPublished(reportedAt, given, paid);
    }

    // ------------------------------------------------------------------ views

    function terms() external view returns (Terms memory) {
        return _terms;
    }

    function members() external view returns (address[] memory) {
        return _members;
    }

    /// @notice Handles only. Each member can decrypt their own envelope and nobody else's.
    function envelopesOf(uint256 round_) external view returns (Envelope[] memory) {
        return _envelopes[round_];
    }

    function drawnBy(address member) external view returns (euint32 drawn, uint256 inSeason) {
        return (_drawn[member], _drawnSeason[member]);
    }

    function reportHandles() external view returns (euint64 given, euint64 paid) {
        return (_reportGiven, _reportPaid);
    }

    function season() public view returns (uint256) {
        return (round - 1) / _terms.roundsPerSeason + 1;
    }

    // --------------------------------------------------------------- internal

    function _closeRound() private {
        uint256 count = _envelopes[round].length;
        if (block.timestamp < closesAt || count < _terms.quorum) revert NotYet();
        // No more than every ask at its maximum can be paid, so the rest of the hat can be ignored here. Fits 32 bits.
        uint64 most = uint64(_terms.maxAsk) * uint64(count);
        _hatUnits = _keep(FHE.asEuint32(FHE.min(FHE.div(_hat, unit), most)));
        _level = _keep(FHE.asEuint32(0));
        uint8 bits;
        for (uint32 m = _terms.maxAsk; m != 0; m >>= 1) ++bits;
        _bit = bits;
        phase = Phase.Leveling;
        emit RoundClosed(round, count);
    }

    function _search() private {
        Envelope[] storage envelopes = _envelopes[round];
        uint256 count = envelopes.length;
        euint32 level = _level;
        uint8 bit = _bit;
        for (uint256 step; step < BITS_PER_STEP && bit != 0; ++step) {
            --bit;
            euint32 candidate = FHE.add(level, uint32(1) << bit);
            euint32 sum = FHE.min(envelopes[0].ask, candidate);
            for (uint256 i = 1; i < count; ++i) sum = FHE.add(sum, FHE.min(envelopes[i].ask, candidate));
            level = FHE.select(FHE.le(sum, _hatUnits), candidate, level);
        }
        _level = _keep(level);
        _bit = bit;
        if (bit == 0) {
            phase = Phase.Paying;
            _cursor = 0;
        }
    }

    function _pay() private {
        Envelope[] storage envelopes = _envelopes[round];
        uint256 end = _batchEnd(envelopes.length);
        euint64 hat = _hat;
        euint64 total = returning ? _givenTotal : _paidTotal;
        for (uint256 i = _cursor; i < end; ++i) {
            Envelope storage e = envelopes[i];
            if (_skips(e.member)) continue;
            euint64 amount;
            if (returning) {
                amount = e.give;
                total = FHE.sub(total, amount);
            } else {
                euint32 whole = FHE.min(e.ask, _level);
                euint32 drawn = _keep(FHE.add(_drawnThisSeason(e.member), whole));
                FHE.allow(drawn, e.member);
                _drawn[e.member] = drawn;
                _drawnSeason[e.member] = season();
                amount = FHE.mul(FHE.asEuint64(whole), unit);
                total = FHE.add(total, amount);
            }
            hat = FHE.sub(hat, amount);
            e.paid = _send(e.member, amount);
        }
        _hat = _keep(hat);
        if (returning) _givenTotal = _keep(total);
        else _paidTotal = _keep(total);
        _cursor = end;
        if (end == envelopes.length) _finishRound();
    }

    function _finishRound() private {
        if (returning) {
            returning = false;
            emit RoundReturned(round);
        } else {
            ++settledRounds;
            _givenSettled = _givenTotal;
            _paidSettled = _paidTotal;
            emit RoundSettled(round);
        }
        if (closeVotes * 2 > _members.length) {
            _share = _keep(FHE.div(_hat, uint64(_members.length)));
            _cursor = 0;
            phase = Phase.Sharing;
            return;
        }
        ++round;
        closesAt = block.timestamp + _terms.roundLength;
        phase = Phase.Open;
        emit RoundOpened(round, closesAt);
    }

    function _payShares() private {
        uint256 end = _batchEnd(_members.length);
        for (uint256 i = _cursor; i < end; ++i) {
            if (!_skips(_members[i])) _send(_members[i], _share);
        }
        _cursor = end;
        if (end == _members.length) {
            phase = Phase.Closed;
            emit FundClosed();
        }
    }

    function _batchEnd(uint256 length) private view returns (uint256 end) {
        end = _cursor + PAYMENTS_PER_STEP;
        if (end > length) end = length;
    }

    /// Asks first instead of catching a failed transfer: a caller could make one fail by sending too little gas. A
    /// paused token still reverts, so the round waits and nobody loses their turn.
    function _skips(address member) private returns (bool blocked) {
        (bool ok, bytes memory out) = address(token).staticcall(abi.encodeCall(IBlocklist.isBlocked, (member)));
        blocked = ok && out.length == 32 && uint256(bytes32(out)) != 0;
        if (blocked) emit PaymentSkipped(round, member);
    }

    /// Takes tokens from the caller into the hat. Moves zero if the caller does not hold enough.
    function _pull(euint64 amount) private returns (euint64 given) {
        FHE.allowTransient(amount, address(token));
        given = _keep(token.confidentialTransferFrom(msg.sender, address(this), amount));
        FHE.allow(given, msg.sender);
        _hat = _keep(FHE.add(_hat, given));
        _givenTotal = _keep(FHE.add(_givenTotal, given));
    }

    function _send(address to, euint64 amount) private returns (euint64 sent) {
        FHE.allowTransient(amount, address(token));
        sent = _keep(token.confidentialTransfer(to, amount));
        FHE.allow(sent, to);
    }

    /// The draw count starts again each season. Which season it is, is public.
    function _drawnThisSeason(address member) private returns (euint32) {
        return _drawnSeason[member] == season() ? _drawn[member] : FHE.asEuint32(0);
    }

    function _expect(Phase wanted) private view {
        if (phase != wanted) revert WrongPhase(phase);
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }

    function _keep(euint32 v) private returns (euint32) {
        FHE.allowThis(v);
        return v;
    }
}
