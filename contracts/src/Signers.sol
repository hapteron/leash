// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {MultiSignerERC7913} from "@openzeppelin/contracts/utils/cryptography/signers/MultiSignerERC7913.sol";

/// @notice A post-quantum key as a contract. It confirms signatures of its key through ERC-1271, so every contract that
/// accepts contract accounts accepts the key. The key is the immutable argument of a clone and can never change.
contract PqSigner is IERC1271 {
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        bytes memory key = Clones.fetchCloneArgs(address(this));
        // X Layer's precompile for ML-DSA takes messages of any length. Without this check, bytes behind the real signature would
        // become the beginning of the message, and a signature that this key made for something else could count here.
        if (signature.length != (key.length == 32 ? 7856 : 3309)) return 0xffffffff;
        // What Hapteron signs: its mark, the domain "leash" with its length, the kind (4 is a message), the content.
        bytes32 m = sha256(abi.encodePacked("Hapteron/1", uint24(5), "leash", uint8(4), hash));
        // The precompiles answer 1 or 0, and with nothing at all while they are switched off.
        (bool done, bytes memory answer) = key.length == 32
            ? address(0x786C617965720000000000000000000000000101).staticcall(abi.encodePacked(key, m, signature))  // SLH-DSA
            : address(0x786C617965720000000000000000000000000100).staticcall(abi.encodePacked(key, signature, m)); // ML-DSA
        bool valid = done && answer.length == 32 && uint256(bytes32(answer)) == 1;
        return valid ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }
}

/// @notice Several signers of which some are enough. Its members can never change.
contract SignerGroup is MultiSignerERC7913, IERC1271 {
    constructor(bytes[] memory signers, uint64 threshold) MultiSignerERC7913(signers, threshold) {}

    /// @dev The threshold is zero only if another account runs this code without its storage, for example through EIP-7702.
    /// There, no signature at all would be enough.
    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        bool valid = threshold() != 0 && _rawSignatureValidation(hash, signature);
        return valid ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }
}

/// @notice Creates signers, one for each key, and remembers which of them a quantum computer cannot imitate.
contract Signers {
    address private immutable _signer = address(new PqSigner());

    mapping(address signer => bool) public isPostQuantum;

    event Created(address indexed signer, bool postQuantum);

    error UnknownAlgorithm();

    /// @param key Of ML-DSA-65 (1952 bytes) or SLH-DSA-SHA2-128s (32 bytes). Creating it again changes nothing.
    function create(bytes calldata key) external returns (address signer) {
        if (key.length != 1952 && key.length != 32) revert UnknownAlgorithm();
        signer = addressOf(key);
        if (isPostQuantum[signer]) return signer;
        Clones.cloneDeterministicWithImmutableArgs(_signer, key, 0);
        isPostQuantum[signer] = true;
        emit Created(signer, true);
    }

    function addressOf(bytes calldata key) public view returns (address) {
        return Clones.predictDeterministicAddressWithImmutableArgs(_signer, key, 0);
    }

    /// @notice A group is post-quantum if the others alone are too few. Creating it again only looks at its members again:
    /// some of them may have been created in the meantime.
    function createGroup(bytes[] calldata members, uint64 threshold) external returns (address group) {
        uint256 others;
        for (uint256 i; i < members.length; ++i) {
            if (members[i].length != 20 || !isPostQuantum[address(bytes20(members[i]))]) ++others;
        }
        group = addressOfGroup(members, threshold);
        if (group.code.length == 0) new SignerGroup{salt: 0}(members, threshold);
        isPostQuantum[group] = others < threshold;
        emit Created(group, others < threshold);
    }

    /// @notice It says who the members are. If it depended on the order in which groups are made, an owner could end up with
    /// the group of somebody else.
    function addressOfGroup(bytes[] calldata members, uint64 threshold) public view returns (address) {
        bytes memory init = abi.encodePacked(type(SignerGroup).creationCode, abi.encode(members, threshold));
        return Create2.computeAddress(0, keccak256(init));
    }
}
