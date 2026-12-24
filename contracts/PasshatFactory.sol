// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {Passhat} from "./Passhat.sol";

/// @title Creates funds and remembers which addresses are real ones. Has no power over them.
contract PasshatFactory {
    IERC7984 public immutable token;
    address[] private _funds;
    mapping(address => bool) public isFund;

    event FundCreated(address indexed fund, address indexed by, string name);

    constructor(IERC7984 token_) {
        token = token_;
    }

    function create(
        string calldata name,
        address[] calldata members,
        Passhat.Terms calldata terms
    ) external returns (Passhat fund) {
        fund = new Passhat(token, name, members, terms);
        _funds.push(address(fund));
        isFund[address(fund)] = true;
        emit FundCreated(address(fund), msg.sender, name);
    }

    function funds() external view returns (address[] memory) {
        return _funds;
    }
}
