// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Create2} from "@openzeppelin/contracts/utils/Create2.sol";
import {Forwarder} from "./Forwarder.sol";
import {Leash} from "./Leash.sol";
import {Signers} from "./Signers.sol";

/// @notice Creates vaults at addresses that commit to all their settings, and remembers them, so that a payee
/// can tell a real vault from a contract that only looks like one. It has no owner and no power over a vault.
/// @dev Anyone can create a vault for anyone, with any token and any emergency address. So an owner pays only into the address
/// that `predict` gives for settings of his own, and a payee also looks at the token of the vault.
contract LeashFactory {
    Signers public immutable signers = new Signers();
    Forwarder public immutable forwarder = new Forwarder();

    mapping(address vault => bool) public isVault;

    event Created(address indexed vault, address indexed token, address indexed emergencyAddress);

    /// @param root The account of the owner, made by `signers`.
    /// @dev Calling it again with the same settings returns the same vault, so being front-run does no harm. Only the token can make a
    /// difference: a vault that was made before the token got EIP-3009 never has one-time payments.
    function create(Leash.Settings calldata s, address root, bytes32 salt) external returns (address vault) {
        vault = predict(s, root, salt);
        if (isVault[vault]) return vault;
        isVault[vault] = true;
        new Leash{salt: salt}(s, root, signers, address(forwarder));
        emit Created(vault, address(s.token), s.emergencyAddress);
    }

    function predict(Leash.Settings calldata s, address root, bytes32 salt) public view returns (address) {
        bytes memory init = abi.encodePacked(type(Leash).creationCode, abi.encode(s, root, signers, forwarder));
        return Create2.computeAddress(salt, keccak256(init));
    }
}
