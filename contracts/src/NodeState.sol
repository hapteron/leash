// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @dev Everything that a payment has to know about a node, in one word of storage. From the lowest bits to the highest:
///
///     capLeft 80 | floorLeft 80 | epoch 29 | exists 1 | stopped 1 | restricted 1 | expiry 32 | parent 32
///
/// The first two are what is left of the cap and of the floor in this epoch. An epoch has at least 60 seconds, so 29 bits last
/// for 1,000 years. The word of a node that does not exist is 0.
type NodeState is uint256;

using {
    capLeft,
    floorLeft,
    epoch,
    isIn,
    exists,
    stopped,
    restricted,
    expiry,
    parent,
    withLeft,
    take,
    takeAtRoot,
    withStopped,
    withRestricted,
    withExpiry
} for NodeState global;

uint256 constant MASK_80 = type(uint80).max;
uint256 constant MASK_29 = (1 << 29) - 1;
uint256 constant EXISTS = 1 << 189;
uint256 constant STOPPED = 1 << 190;
uint256 constant RESTRICTED = 1 << 191;

function newNodeState(uint32 parent_, uint32 expiry_) pure returns (NodeState) {
    return NodeState.wrap((uint256(parent_) << 224) | (uint256(expiry_) << 192) | EXISTS);
}

function capLeft(NodeState s) pure returns (uint256) {
    return NodeState.unwrap(s) & MASK_80;
}

function floorLeft(NodeState s) pure returns (uint256) {
    return (NodeState.unwrap(s) >> 80) & MASK_80;
}

function epoch(NodeState s) pure returns (uint256) {
    return (NodeState.unwrap(s) >> 160) & MASK_29;
}

function isIn(NodeState s, uint256 e) pure returns (bool) {
    return epoch(s) == e & MASK_29;
}

function exists(NodeState s) pure returns (bool) {
    return NodeState.unwrap(s) & EXISTS != 0;
}

function stopped(NodeState s) pure returns (bool) {
    return NodeState.unwrap(s) & STOPPED != 0;
}

function restricted(NodeState s) pure returns (bool) {
    return NodeState.unwrap(s) & RESTRICTED != 0;
}

function expiry(NodeState s) pure returns (uint256) {
    return (NodeState.unwrap(s) >> 192) & type(uint32).max;
}

function parent(NodeState s) pure returns (uint256) {
    return NodeState.unwrap(s) >> 224;
}

/// @dev No number is ever larger than the largest cap. If one were, it would change the fields above it.
function withLeft(NodeState s, uint256 capLeft_, uint256 floorLeft_, uint256 e) pure returns (NodeState) {
    assert(capLeft_ | floorLeft_ <= MASK_80);
    uint256 rest = NodeState.unwrap(s) >> 189;
    return NodeState.wrap((rest << 189) | ((e & MASK_29) << 160) | (floorLeft_ << 80) | capLeft_);
}

/// @dev Take `a` from what is left of the cap, and `covered` from what is left of the floor. The caller has checked that this much is
/// left. Then it is a subtraction that changes nothing else in the word (`word_take`).
function take(NodeState s, uint256 a, uint256 covered) pure returns (NodeState) {
    unchecked {
        return NodeState.wrap(NodeState.unwrap(s) - a - (covered << 80));
    }
}

/// @dev At the root, the second number is what was used, and `a` is added to it. The sum of the two is the cap, so it still fits
/// (`word_take_root`).
function takeAtRoot(NodeState s, uint256 a) pure returns (NodeState) {
    unchecked {
        return NodeState.wrap(NodeState.unwrap(s) - a + (a << 80));
    }
}

/// @dev Nothing ever takes this back.
function withStopped(NodeState s) pure returns (NodeState) {
    return NodeState.wrap(NodeState.unwrap(s) | STOPPED);
}

function withRestricted(NodeState s, bool on) pure returns (NodeState) {
    uint256 rest = NodeState.unwrap(s) & ~RESTRICTED;
    return NodeState.wrap(on ? rest | RESTRICTED : rest);
}

function withExpiry(NodeState s, uint32 expiry_) pure returns (NodeState) {
    uint256 rest = NodeState.unwrap(s) & ~(uint256(type(uint32).max) << 192);
    return NodeState.wrap(rest | (uint256(expiry_) << 192));
}
