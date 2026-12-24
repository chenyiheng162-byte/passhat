// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice The one function of Zama's access list that the tests read.
interface IAclProbe {
    function isAllowed(bytes32 handle, address account) external view returns (bool);
}
