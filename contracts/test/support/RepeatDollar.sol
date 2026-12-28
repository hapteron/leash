// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {TestDollar} from "./TestDollar.sol";

/// @dev Like USDG, this token does not fail if a payment is collected a second time. But no money moves.
contract RepeatDollar is TestDollar {
    event AuthorizationAlreadyUsed(address indexed authorizer, bytes32 indexed nonce);

    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        bytes memory signature
    ) public override {
        if (authorizationState[from][nonce]) emit AuthorizationAlreadyUsed(from, nonce);
        else super.transferWithAuthorization(from, to, value, validAfter, validBefore, nonce, signature);
    }
}
