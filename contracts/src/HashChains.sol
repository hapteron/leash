// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Hashes} from "@openzeppelin/contracts/utils/cryptography/Hashes.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @notice Paying by hash. A stream has 2^treeHeight hash chains of `chainLength` links each, and a Merkle tree
/// commits to all chains. Link k of chain c pays for c * chainLength + k units.
library HashChains {
    /// @notice The Merkle root that link `link` of chain `chain` leads to.
    /// @param id The reservation. It is hashed into every link, so a link is worth nothing in any other reservation.
    function rootOf(bytes32 id, uint256 chain, uint256 link, bytes32 value, bytes32[] calldata path)
        internal
        pure
        returns (bytes32)
    {
        bytes32 salt = Hashes.efficientKeccak256(id, bytes32(chain));
        // link k -> link k - 1 -> … -> link 0 -> leaf of the tree
        for (uint256 i; i <= link; ++i) {
            value = Hashes.efficientKeccak256(salt, value);
        }
        return MerkleProof.processProofCalldata(path, value);
    }
}
