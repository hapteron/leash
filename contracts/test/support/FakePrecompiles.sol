// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @dev These stand in for X Layer's precompiles, which Foundry does not have. A test signature has the right length and
/// begins with sha256(key, message), so a wrong key or message is refused. Real signatures are tested
/// in test/sdk.test.ts of the SDK.
///
/// Key (1952 bytes), signature (3309), message. As in the real one (xlayer_ml_dsa.rs in okx/optimism), the message can have any
/// length.
contract FakeMlDsa {
    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length < 5261) return abi.encode(0);
        bytes32 expected = sha256(abi.encodePacked(input[:1952], input[5261:]));
        return abi.encode(bytes32(input[1952:1984]) == expected ? 1 : 0);
    }
}

/// @dev Key (32 bytes), message (32), signature (7856). The real one also wants exactly this length.
contract FakeSlhDsa {
    fallback(bytes calldata input) external returns (bytes memory) {
        if (input.length != 7920) return abi.encode(0);
        return abi.encode(bytes32(input[64:96]) == sha256(input[:64]) ? 1 : 0);
    }
}
