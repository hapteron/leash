// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @dev The money of a vault, in one word of storage. From the lowest bits to the highest:
///
///     free 112 | spent 112 | epoch 32
///
/// `free` is not reserved, `spent` is what was paid or reserved in `epoch`.
type FundsState is uint256;

using {free, spentIn, epoch} for FundsState global;

function newFundsState(uint256 free_, uint256 spent_, uint256 e) pure returns (FundsState) {
    SafeCast.toUint112(free_ + spent_); // then both fit
    return FundsState.wrap(free_ | (spent_ << 112) | (e << 224));
}

function free(FundsState f) pure returns (uint256) {
    return FundsState.unwrap(f) & type(uint112).max;
}

/// @dev What was paid or reserved in epoch `e`. In a new epoch, that is nothing yet.
function spentIn(FundsState f, uint256 e) pure returns (uint256) {
    return epoch(f) == e ? (FundsState.unwrap(f) >> 112) & type(uint112).max : 0;
}

function epoch(FundsState f) pure returns (uint256) {
    return FundsState.unwrap(f) >> 224;
}
