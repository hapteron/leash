// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @notice The calls that a node can make, without the number of the node and without the salt of a reservation. The tests write
/// them in this form, and `LeashTest` adds the rest.
interface IActions {
    // the node spends its own budget
    function pay(address payee, uint80 amount) external;
    function reserveOneTimePayment(address payee, uint80 amount, uint40 expiry, bytes32 secretHash) external;
    function reserveStream(address payee, uint80 price, uint40 expiry, uint16 chainLength, uint8 treeHeight, bytes32 root)
        external;

    // the node changes nodes below itself
    function addNode(uint32 parent, uint32 next, uint80 cap, uint80 floor, uint32 expiry, address authority, bytes32 stopHash)
        external;
    function setLimits(uint32 node, uint80 cap, uint80 floor, uint32 expiry) external;
    function setAuthority(uint32 node, address authority) external;
    function setStopHash(uint32 node, bytes32 stopHash) external;
    function restrictPayees(uint32 node, bool on) external;
    function allowPayee(uint32 node, address payee, bool ok) external;
    function stopNode(uint32 node) external;

    // the root only
    function withdraw(address to, uint112 amount) external;
    function withdrawOtherToken(address otherToken, address to, uint256 amount) external;
}
