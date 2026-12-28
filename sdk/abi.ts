// Written by scripts/abi.ts. Do not edit.

export const leashAbi = [
 {
  "type": "constructor",
  "inputs": [
   {
    "name": "s",
    "type": "tuple",
    "internalType": "struct Leash.Settings",
    "components": [
     {
      "name": "token",
      "type": "address",
      "internalType": "contract IERC20"
     },
     {
      "name": "emergencyAddress",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "period",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxTerm",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxDepth",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "pqOnly",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "cap",
      "type": "uint80",
      "internalType": "uint80"
     },
     {
      "name": "expiry",
      "type": "uint40",
      "internalType": "uint40"
     },
     {
      "name": "stopHash",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "emergencyHash",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   },
   {
    "name": "authority",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "signers_",
    "type": "address",
    "internalType": "contract Signers"
   },
   {
    "name": "forwarder",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "addNode",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "p",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "next",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "cap",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "floor",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "expiry",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "authority",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "stopHash",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "allowPayee",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "ok",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "allowed",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "available",
  "inputs": [
   {
    "name": "v",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "claim",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "chain",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "link",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "value",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "path",
    "type": "bytes32[]",
    "internalType": "bytes32[]"
   }
  ],
  "outputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "emergencyAddress",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "emergencyHash",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "emergencyWithdraw",
  "inputs": [
   {
    "name": "secret",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "epoch",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint32",
    "internalType": "uint32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "funds",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Leash.Funds",
    "components": [
     {
      "name": "free",
      "type": "uint112",
      "internalType": "uint112"
     },
     {
      "name": "total",
      "type": "uint112",
      "internalType": "uint112"
     },
     {
      "name": "epoch",
      "type": "uint32",
      "internalType": "uint32"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "hashOf",
  "inputs": [
   {
    "name": "secret",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "stateMutability": "pure"
 },
 {
  "type": "function",
  "name": "isTrustedForwarder",
  "inputs": [
   {
    "name": "forwarder",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "isValidSignature",
  "inputs": [
   {
    "name": "hash",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "signature",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes4",
    "internalType": "bytes4"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "maxDepth",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "maxTerm",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "multicall",
  "inputs": [
   {
    "name": "data",
    "type": "bytes[]",
    "internalType": "bytes[]"
   }
  ],
  "outputs": [
   {
    "name": "results",
    "type": "bytes[]",
    "internalType": "bytes[]"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "node",
  "inputs": [
   {
    "name": "v",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Leash.Node",
    "components": [
     {
      "name": "status",
      "type": "tuple",
      "internalType": "struct Leash.Status",
      "components": [
       {
        "name": "parent",
        "type": "uint40",
        "internalType": "uint40"
       },
       {
        "name": "depth",
        "type": "uint8",
        "internalType": "uint8"
       },
       {
        "name": "stopped",
        "type": "bool",
        "internalType": "bool"
       },
       {
        "name": "restricted",
        "type": "bool",
        "internalType": "bool"
       },
       {
        "name": "classical",
        "type": "bool",
        "internalType": "bool"
       },
       {
        "name": "expiry",
        "type": "uint40",
        "internalType": "uint40"
       },
       {
        "name": "epoch",
        "type": "uint32",
        "internalType": "uint32"
       },
       {
        "name": "used",
        "type": "uint80",
        "internalType": "uint80"
       }
      ]
     },
     {
      "name": "limits",
      "type": "tuple",
      "internalType": "struct Leash.Limits",
      "components": [
       {
        "name": "cap",
        "type": "uint80",
        "internalType": "uint80"
       },
       {
        "name": "floor",
        "type": "uint80",
        "internalType": "uint80"
       },
       {
        "name": "childFloors",
        "type": "uint80",
        "internalType": "uint80"
       }
      ]
     },
     {
      "name": "authority",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "stopHash",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "oneTimePaymentDigest",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "pay",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint80",
    "internalType": "uint80"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "period",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "pqOnly",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "recordDeposit",
  "inputs": [],
  "outputs": [
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "release",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "reservation",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "tuple",
    "internalType": "struct Leash.Reservation",
    "components": [
     {
      "name": "node",
      "type": "uint40",
      "internalType": "uint40"
     },
     {
      "name": "epoch",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "expiry",
      "type": "uint40",
      "internalType": "uint40"
     },
     {
      "name": "kind",
      "type": "uint8",
      "internalType": "enum Leash.Kind"
     },
     {
      "name": "treeHeight",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "chainLength",
      "type": "uint16",
      "internalType": "uint16"
     },
     {
      "name": "claimed",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "left",
      "type": "uint80",
      "internalType": "uint80"
     },
     {
      "name": "payee",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "price",
      "type": "uint80",
      "internalType": "uint80"
     },
     {
      "name": "commitment",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "reservationId",
  "inputs": [
   {
    "name": "by",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "reserveOneTimePayment",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "expiry",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "secretHash",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "reserveStream",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "price",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "expiry",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "chainLength",
    "type": "uint16",
    "internalType": "uint16"
   },
   {
    "name": "treeHeight",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "root",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "reserved",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint112",
    "internalType": "uint112"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "restrictPayees",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "on",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setAuthority",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "authority",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setLimits",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "cap",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "floor",
    "type": "uint80",
    "internalType": "uint80"
   },
   {
    "name": "expiry",
    "type": "uint40",
    "internalType": "uint40"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "setStopHash",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "stopHash",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "signers",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract Signers"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "size",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "uint40",
    "internalType": "uint40"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "stopNode",
  "inputs": [
   {
    "name": "by",
    "type": "uint40",
    "internalType": "uint40"
   },
   {
    "name": "v",
    "type": "uint40",
    "internalType": "uint40"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "stopWithSecret",
  "inputs": [
   {
    "name": "v",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "secret",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "token",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract IERC20"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "trustedForwarder",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "tryMulticall",
  "inputs": [
   {
    "name": "gasEach",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "data",
    "type": "bytes[]",
    "internalType": "bytes[]"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "withdraw",
  "inputs": [
   {
    "name": "to",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint112",
    "internalType": "uint112"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "withdrawOtherToken",
  "inputs": [
   {
    "name": "other",
    "type": "address",
    "internalType": "contract IERC20"
   },
   {
    "name": "to",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "outputs": [],
  "stateMutability": "nonpayable"
 },
 {
  "type": "event",
  "name": "AuthoritySet",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "authority",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "classical",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Claimed",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "payee",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "DepositRecorded",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "EmergencyWithdrawal",
  "inputs": [
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "LimitsSet",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "cap",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "floor",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "expiry",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "NodeAdded",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "parent",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "cap",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "floor",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "expiry",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "NodeStopped",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "bySecret",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "OtherTokenWithdrawn",
  "inputs": [
   {
    "name": "otherToken",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "to",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Paid",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "PayeeAllowed",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "ok",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "PayeesRestricted",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "on",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Released",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Reserved",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "indexed": true,
    "internalType": "bytes32"
   },
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "expiry",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "kind",
    "type": "uint8",
    "indexed": false,
    "internalType": "enum Leash.Kind"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Skipped",
  "inputs": [
   {
    "name": "index",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "err",
    "type": "bytes4",
    "indexed": false,
    "internalType": "bytes4"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "StopHashSet",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "indexed": true,
    "internalType": "uint256"
   },
   {
    "name": "stopHash",
    "type": "bytes32",
    "indexed": false,
    "internalType": "bytes32"
   }
  ],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "Withdrawn",
  "inputs": [
   {
    "name": "to",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "amount",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "AddressEmptyCode",
  "inputs": [
   {
    "name": "target",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "AlreadyReserved",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ]
 },
 {
  "type": "error",
  "name": "AlreadyStopped",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "BadLimits",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadLink",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadSecret",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadSettings",
  "inputs": []
 },
 {
  "type": "error",
  "name": "ChildFloorsTooHigh",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "FailedCall",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NoSuchNode",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NoSuchReservation",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotAbove",
  "inputs": [
   {
    "name": "by",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotActive",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotEnoughFunds",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NothingToDo",
  "inputs": []
 },
 {
  "type": "error",
  "name": "OtherAuthority",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "OtherNumber",
  "inputs": [
   {
    "name": "next",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "OverCap",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "PayeeNotAllowed",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "PostQuantumOnly",
  "inputs": []
 },
 {
  "type": "error",
  "name": "ReentrancyGuardReentrantCall",
  "inputs": []
 },
 {
  "type": "error",
  "name": "SafeCastOverflowedUintDowncast",
  "inputs": [
   {
    "name": "bits",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "value",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "SafeERC20FailedOperation",
  "inputs": [
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "TooDeep",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooEarly",
  "inputs": [
   {
    "name": "expiry",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "TooLittleGas",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooLong",
  "inputs": []
 }
] as const

export const signersAbi = [
 {
  "type": "function",
  "name": "addressOf",
  "inputs": [
   {
    "name": "key",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "addressOfGroup",
  "inputs": [
   {
    "name": "members",
    "type": "bytes[]",
    "internalType": "bytes[]"
   },
   {
    "name": "threshold",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "create",
  "inputs": [
   {
    "name": "key",
    "type": "bytes",
    "internalType": "bytes"
   }
  ],
  "outputs": [
   {
    "name": "signer",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "createGroup",
  "inputs": [
   {
    "name": "members",
    "type": "bytes[]",
    "internalType": "bytes[]"
   },
   {
    "name": "threshold",
    "type": "uint64",
    "internalType": "uint64"
   }
  ],
  "outputs": [
   {
    "name": "group",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "isPostQuantum",
  "inputs": [
   {
    "name": "signer",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "event",
  "name": "Created",
  "inputs": [
   {
    "name": "signer",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "postQuantum",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "CloneArgumentsTooLong",
  "inputs": []
 },
 {
  "type": "error",
  "name": "Create2EmptyBytecode",
  "inputs": []
 },
 {
  "type": "error",
  "name": "FailedDeployment",
  "inputs": []
 },
 {
  "type": "error",
  "name": "InsufficientBalance",
  "inputs": [
   {
    "name": "balance",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "needed",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "UnknownAlgorithm",
  "inputs": []
 }
] as const

export const forwarderAbi = [
 {
  "type": "function",
  "name": "eip712Domain",
  "inputs": [],
  "outputs": [
   {
    "name": "fields",
    "type": "bytes1",
    "internalType": "bytes1"
   },
   {
    "name": "name",
    "type": "string",
    "internalType": "string"
   },
   {
    "name": "version",
    "type": "string",
    "internalType": "string"
   },
   {
    "name": "chainId",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "verifyingContract",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   },
   {
    "name": "extensions",
    "type": "uint256[]",
    "internalType": "uint256[]"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "execute",
  "inputs": [
   {
    "name": "request",
    "type": "tuple",
    "internalType": "struct ERC2771Forwarder.ForwardRequestData",
    "components": [
     {
      "name": "from",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "to",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "value",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "gas",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "deadline",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "data",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "signature",
      "type": "bytes",
      "internalType": "bytes"
     }
    ]
   }
  ],
  "outputs": [],
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "executeBatch",
  "inputs": [
   {
    "name": "requests",
    "type": "tuple[]",
    "internalType": "struct ERC2771Forwarder.ForwardRequestData[]",
    "components": [
     {
      "name": "from",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "to",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "value",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "gas",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "deadline",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "data",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "signature",
      "type": "bytes",
      "internalType": "bytes"
     }
    ]
   },
   {
    "name": "refundReceiver",
    "type": "address",
    "internalType": "address payable"
   }
  ],
  "outputs": [],
  "stateMutability": "payable"
 },
 {
  "type": "function",
  "name": "nonces",
  "inputs": [
   {
    "name": "owner",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "uint256",
    "internalType": "uint256"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "verify",
  "inputs": [
   {
    "name": "request",
    "type": "tuple",
    "internalType": "struct ERC2771Forwarder.ForwardRequestData",
    "components": [
     {
      "name": "from",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "to",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "value",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "gas",
      "type": "uint256",
      "internalType": "uint256"
     },
     {
      "name": "deadline",
      "type": "uint48",
      "internalType": "uint48"
     },
     {
      "name": "data",
      "type": "bytes",
      "internalType": "bytes"
     },
     {
      "name": "signature",
      "type": "bytes",
      "internalType": "bytes"
     }
    ]
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "event",
  "name": "EIP712DomainChanged",
  "inputs": [],
  "anonymous": false
 },
 {
  "type": "event",
  "name": "ExecutedForwardRequest",
  "inputs": [
   {
    "name": "signer",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "nonce",
    "type": "uint256",
    "indexed": false,
    "internalType": "uint256"
   },
   {
    "name": "success",
    "type": "bool",
    "indexed": false,
    "internalType": "bool"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "ERC2771ForwarderExpiredRequest",
  "inputs": [
   {
    "name": "deadline",
    "type": "uint48",
    "internalType": "uint48"
   }
  ]
 },
 {
  "type": "error",
  "name": "ERC2771ForwarderInvalidSigner",
  "inputs": [
   {
    "name": "signer",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "from",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "ERC2771ForwarderMismatchedValue",
  "inputs": [
   {
    "name": "requestedValue",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "msgValue",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "ERC2771UntrustfulTarget",
  "inputs": [
   {
    "name": "target",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "forwarder",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "FailedCall",
  "inputs": []
 },
 {
  "type": "error",
  "name": "InsufficientBalance",
  "inputs": [
   {
    "name": "balance",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "needed",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "InvalidAccountNonce",
  "inputs": [
   {
    "name": "account",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "currentNonce",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "InvalidShortString",
  "inputs": []
 },
 {
  "type": "error",
  "name": "StringTooLong",
  "inputs": [
   {
    "name": "str",
    "type": "string",
    "internalType": "string"
   }
  ]
 }
] as const

export const factoryAbi = [
 {
  "type": "function",
  "name": "create",
  "inputs": [
   {
    "name": "s",
    "type": "tuple",
    "internalType": "struct Leash.Settings",
    "components": [
     {
      "name": "token",
      "type": "address",
      "internalType": "contract IERC20"
     },
     {
      "name": "emergencyAddress",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "period",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxTerm",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxDepth",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "pqOnly",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "cap",
      "type": "uint80",
      "internalType": "uint80"
     },
     {
      "name": "expiry",
      "type": "uint40",
      "internalType": "uint40"
     },
     {
      "name": "stopHash",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "emergencyHash",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   },
   {
    "name": "root",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "vault",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "nonpayable"
 },
 {
  "type": "function",
  "name": "forwarder",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract Forwarder"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "isVault",
  "inputs": [
   {
    "name": "vault",
    "type": "address",
    "internalType": "address"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "bool",
    "internalType": "bool"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "predict",
  "inputs": [
   {
    "name": "s",
    "type": "tuple",
    "internalType": "struct Leash.Settings",
    "components": [
     {
      "name": "token",
      "type": "address",
      "internalType": "contract IERC20"
     },
     {
      "name": "emergencyAddress",
      "type": "address",
      "internalType": "address"
     },
     {
      "name": "period",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxTerm",
      "type": "uint32",
      "internalType": "uint32"
     },
     {
      "name": "maxDepth",
      "type": "uint8",
      "internalType": "uint8"
     },
     {
      "name": "pqOnly",
      "type": "bool",
      "internalType": "bool"
     },
     {
      "name": "cap",
      "type": "uint80",
      "internalType": "uint80"
     },
     {
      "name": "expiry",
      "type": "uint40",
      "internalType": "uint40"
     },
     {
      "name": "stopHash",
      "type": "bytes32",
      "internalType": "bytes32"
     },
     {
      "name": "emergencyHash",
      "type": "bytes32",
      "internalType": "bytes32"
     }
    ]
   },
   {
    "name": "root",
    "type": "address",
    "internalType": "address"
   },
   {
    "name": "salt",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "address"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "function",
  "name": "signers",
  "inputs": [],
  "outputs": [
   {
    "name": "",
    "type": "address",
    "internalType": "contract Signers"
   }
  ],
  "stateMutability": "view"
 },
 {
  "type": "event",
  "name": "Created",
  "inputs": [
   {
    "name": "vault",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "token",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   },
   {
    "name": "emergencyAddress",
    "type": "address",
    "indexed": true,
    "internalType": "address"
   }
  ],
  "anonymous": false
 },
 {
  "type": "error",
  "name": "AddressEmptyCode",
  "inputs": [
   {
    "name": "target",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "AlreadyReserved",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ]
 },
 {
  "type": "error",
  "name": "AlreadyStopped",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "BadLimits",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadLink",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadSecret",
  "inputs": []
 },
 {
  "type": "error",
  "name": "BadSettings",
  "inputs": []
 },
 {
  "type": "error",
  "name": "ChildFloorsTooHigh",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "FailedCall",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NoSuchNode",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NoSuchReservation",
  "inputs": [
   {
    "name": "id",
    "type": "bytes32",
    "internalType": "bytes32"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotAbove",
  "inputs": [
   {
    "name": "by",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotActive",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "NotEnoughFunds",
  "inputs": []
 },
 {
  "type": "error",
  "name": "NothingToDo",
  "inputs": []
 },
 {
  "type": "error",
  "name": "OtherAuthority",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "OtherNumber",
  "inputs": [
   {
    "name": "next",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "OverCap",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "PayeeNotAllowed",
  "inputs": [
   {
    "name": "node",
    "type": "uint256",
    "internalType": "uint256"
   },
   {
    "name": "payee",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "PostQuantumOnly",
  "inputs": []
 },
 {
  "type": "error",
  "name": "ReentrancyGuardReentrantCall",
  "inputs": []
 },
 {
  "type": "error",
  "name": "SafeCastOverflowedUintDowncast",
  "inputs": [
   {
    "name": "bits",
    "type": "uint8",
    "internalType": "uint8"
   },
   {
    "name": "value",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "SafeERC20FailedOperation",
  "inputs": [
   {
    "name": "token",
    "type": "address",
    "internalType": "address"
   }
  ]
 },
 {
  "type": "error",
  "name": "TooDeep",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooEarly",
  "inputs": [
   {
    "name": "expiry",
    "type": "uint256",
    "internalType": "uint256"
   }
  ]
 },
 {
  "type": "error",
  "name": "TooLittleGas",
  "inputs": []
 },
 {
  "type": "error",
  "name": "TooLong",
  "inputs": []
 }
] as const

/** The code that creates a group. With it, the address of a group can be computed without asking anybody. */
export const signerGroupCode = '0x6080604052346101d857610e458038038061001981610261565b9283398101906040818303126101d85780516001600160401b0381116101d85781019180601f840112156101d8578251926001600160401b03841161024d578360051b60208061006a818401610261565b809781520191830101918383116101d85760208101915b8383106101dc5760208601516001600160401b0381169088908290036101d8575f5b81518110156101505760208160051b830101516014815110610133576100c8816102b0565b15610112576040518151600193928291908190602001835e81015f81520390207f4b35ca4a0708fa3d38267e28bd9478214d7166d3483f78a0f35b00697219d2b25f80a2016100a3565b6040516325e17a4160e01b815290819061012f9060048301610286565b0390fd5b604051630310775b60e21b815290819061012f9060048301610286565b8280156101c957600280546001600160401b031916821790555f548181106101ac577fa1bcbad4ca88e748de7f039cec105095bae000486ab6533efb33a31d79bdae5e602083604051908152a16040516109b590816104908239f35b638249d75760e01b5f5260018060401b031660045260245260445ffd5b63455daa5f60e11b5f5260045ffd5b5f80fd5b82516001600160401b0381116101d857820185603f820112156101d8576020810151916001600160401b03831161024d57610220601f8401601f1916602001610261565b83815260408385010188106101d8575f602085819660408397018386015e83010152815201920191610081565b634e487b7160e01b5f52604160045260245ffd5b6040519190601f01601f191682016001600160401b0381118382101761024d57604052565b602060409281835280519182918282860152018484015e5f828201840152601f01601f1916010190565b604051815190602081818501938085835e60019082019081520301902054610489575f546801000000000000000081101561024d5760018101805f55811015610475575f805282517f290decd9548b62a8d60345a988386fc84ba6bc95484008f6362f93160ef3e56391909101906001600160401b03811161024d578154600181811c9116801561046b575b602082101461045757601f8111610406575b50806020601f82116001146103a5575f9161039a575b508160011b915f199060031b1c19161790555b60205f5492604051928391518091835e81015f8152600181520301902055600190565b90508401515f610364565b5f8481528181209250601f198416905b8181106103ee575090836001949392106103d6575b5050811b019055610377565b8601515f1960f88460031b161c191690555f806103ca565b9192602060018192868b0151815501940192016103b5565b8181111561034e57825f5260205f20601f830160051c906020841061044f575b81601f9101920160051c03905f5b82811061044257505061034e565b5f82820155600101610434565b5f9150610426565b634e487b7160e01b5f52602260045260245ffd5b90607f169061033c565b634e487b7160e01b5f52603260045260245ffd5b50505f9056fe608060405260033611610010575f80fd5b5f3560e01c80631626ba7e146102fc57806342cde4e8146102d657806343b986651461027d57806395fcd0411461006f5763b715be811461004f575f80fd5b3461006b575f36600319011261006b5760205f54604051908152f35b5f80fd5b3461006b57604036600319011261006b576004356001600160401b03811680910361006b576024356001600160401b03811680910361006b575f54908180821091180218908180821091180281188091036100c981610463565b916100d760405193846103a9565b818352601f196100e683610463565b015f5b81811061026c5750505f5b82811061016257836040518091602082016020835281518091526040830190602060408260051b8601019301915f905b82821061013357505050500390f35b919360019193955060206101528192603f198a8203018652885161043f565b9601920192018594939192610124565b5f80528082017f290decd9548b62a8d60345a988386fc84ba6bc95484008f6362f93160ef3e56301604051905f908054908160011c91600181168015610262575b60208410811461024e5783865290811561022757506001146101ee575b5050906101d2816001949303826103a9565b6101dc828761057d565b526101e7818661057d565b50016100f4565b5f908152602081209092505b81831061021157505081016020016101d2826101c0565b60018160209254838688010152019201916101fa565b60ff191660208087019190915292151560051b850190920192506101d291508390506101c0565b634e487b7160e01b5f52602260045260245ffd5b92607f16926101a3565b8060606020809388010152016100e9565b3461006b57602036600319011261006b576004356001600160401b03811161006b576020806102b1819336906004016103f9565b604051928184925191829101835e600190820190815203019020546040519015158152f35b3461006b575f36600319011261006b5760206001600160401b0360025416604051908152f35b3461006b57604036600319011261006b576024356001600160401b03811161006b573660238201121561006b5780600401356001600160401b03811161006b57366024828401011161006b576001600160401b036002541615159182610392575b505015610382576020630b135d3f60e11b5b6040516001600160e01b03199091168152f35b60206001600160e01b031961036f565b6103a292506024016004356104f8565b818061035d565b90601f801991011681019081106001600160401b038211176103ca57604052565b634e487b7160e01b5f52604160045260245ffd5b6001600160401b0381116103ca57601f01601f191660200190565b81601f8201121561006b57803590610410826103de565b9261041e60405194856103a9565b8284526020838301011161006b57815f926020809301838601378301015290565b805180835260209291819084018484015e5f828201840152601f01601f1916010190565b6001600160401b0381116103ca5760051b60200190565b9080601f8301121561006b57813561049181610463565b9261049f60405194856103a9565b81845260208085019260051b8201019183831161006b5760208201905b8382106104cb57505050505090565b81356001600160401b03811161006b576020916104ed878480948801016103f9565b8152019101906104bc565b9180156105765781019060408183031261006b5780356001600160401b03811161006b578261052891830161047a565b9160208201356001600160401b03811161006b57610546920161047a565b9080516001600160401b036002541611159283610564575b50505090565b61056e93506105a5565b5f808061055e565b5050505f90565b80518210156105915760209160051b010190565b634e487b7160e01b5f52603260045260245ffd5b915f5b82518110156105ef576020806105be838661057d565b51604051928184925191829101835e60019082019081520301902054156105e7576001016105a8565b505050505f90565b50906105fa926105fd565b90565b91908051825103610576575f91825b82518410156106a25761061f848461057d565b5161063561062d868561057d565b5187836106f2565b156106985760208151910120908181105f146106585750600190935b019261060c565b93905f5b82811061066d575050600190610651565b610677818661057d565b5160208151910120821461068d5760010161065c565b505050505050505f90565b5050505050505f90565b5050505050600190565b9060208251920151916bffffffffffffffffffffffff19831692601482106106d2575050565b6bffffffffffffffffffffffff1960149290920360031b82901b16169150565b91908251601481105f1461070857505050505f90565b60148103610725575061071d6105fa936106ac565b60601c610859565b9192610730816106ac565b60601c91836014108460141802841891828503948511610845575f95856107d792602061075d8a996103de565b9661076b60405198896103a9565b838852610777846103de565b8883019390601f19013685370101905e6107c96040519384926107b2602085019762495a6360e31b895260606024870152608486019061043f565b91604485015260231984830301606485015261043f565b03601f1981018352826103a9565b51915afa3d1561083e573d6107eb816103de565b906107f960405192836103a9565b81523d5f602083013e5b81610830575b81610812575090565b905060208180518101031261006b576020015162495a6360e31b1490565b905060208151101590610809565b6060610803565b634e487b7160e01b5f52601160045260245ffd5b9190823b6108a8579061086b916108ee565b5060048110156108945715918261088157505090565b6001600160a01b03918216911614919050565b634e487b7160e01b5f52602160045260245ffd5b916020926064835f94519060405193630b135d3f60e11b855260048501526040602485015286820190604485015e01915afa630b135d3f60e11b5f5114601f3d11161690565b815191906041830361091e576109179250602082015190606060408401519301515f1a90610928565b9192909190565b50505f9160029190565b91907f7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a084116109aa579160209360809260ff5f9560405194855216868401526040830152606082015282805260015afa1561099f575f516001600160a01b0381161561099557905f905f90565b505f906001905f90565b6040513d5f823e3d90fd5b5050505f916003919056'
