// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {ERC2771Forwarder} from "@openzeppelin/contracts/metatx/ERC2771Forwarder.sol";
import {Errors} from "@openzeppelin/contracts/utils/Errors.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @notice Carries out requests that were signed by somebody else than the sender. Unlike the original, it also accepts
/// signers that are contracts (ERC-1271), and so post-quantum keys.
contract Forwarder is ERC2771Forwarder("LEASH") {
    function _recoverForwardRequestSigner(ForwardRequestData calldata r) internal view override returns (bool, address) {
        bytes32 hash = _hashTypedDataV4(
            keccak256(
                abi.encode(FORWARD_REQUEST_TYPEHASH, r.from, r.to, r.value, r.gas, nonces(r.from), r.deadline, keccak256(r.data))
            )
        );
        return (SignatureChecker.isValidSignatureNowCalldata(r.from, hash, r.signature), r.from);
    }

    /// @dev In a batch, the original also uses up a request whose call fails. Then anyone could spoil a request by sending it
    /// at a moment when it fails. Here a request is used up only if it was carried out: if its call fails, the whole batch
    /// reverts. As in the original, a batch with an address for refunds skips requests that are not valid any more. But a check of a
    /// signature also says no when it runs out of gas. This leaves only 1/64 of the gas at each level of calls (EIP-150). So if less
    /// than a quarter is left, the batch reverts too. Give it a third more gas than it needs, in case its last request is skipped.
    function _execute(ForwardRequestData calldata r, bool requireValidRequest) internal override returns (bool done) {
        uint256 gas = gasleft();
        uint256 nonce = nonces(r.from);
        done = super._execute(r, requireValidRequest);
        if (!done && (nonces(r.from) != nonce || gasleft() < gas / 4)) revert Errors.FailedCall();
    }
}
