// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// @dev Makes calls for others, as a relayer or a smart account may do. It can also do this from inside of a request of the
/// forwarder, or when it receives money.
contract Relay {
    address private _to;
    bytes private _data;

    function run(address[] calldata to, bytes[] calldata data) external {
        for (uint256 i; i < to.length; ++i) {
            _call(to[i], data[i]);
        }
    }

    function runWhenPaid(address to, bytes calldata data) external {
        (_to, _data) = (to, data);
    }

    receive() external payable {
        _call(_to, _data);
    }

    function isTrustedForwarder(address) external pure returns (bool) {
        return true;
    }

    function _call(address to, bytes memory data) private {
        (bool done,) = to.call(data);
        require(done);
    }
}
