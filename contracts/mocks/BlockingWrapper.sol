// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/interfaces/IERC20Metadata.sol";
import {ConfidentialWrapper} from "./ConfidentialWrapper.sol";

/// @notice Test-only. Refuses blocked accounts and can be paused, like the confidential USDC that Zama runs.
contract BlockingWrapper is ConfidentialWrapper {
    mapping(address => bool) public isBlocked;
    bool public paused;

    error UserBlocked(address account);
    error Paused();

    constructor(IERC20Metadata underlying_) ConfidentialWrapper(underlying_) {}

    function setBlocked(address account, bool blocked) external {
        isBlocked[account] = blocked;
    }

    function setPaused(bool paused_) external {
        paused = paused_;
    }

    function _update(address from, address to, euint64 amount) internal override returns (euint64) {
        if (paused) revert Paused();
        if (isBlocked[from]) revert UserBlocked(from);
        if (isBlocked[to]) revert UserBlocked(to);
        return super._update(from, to, amount);
    }
}
