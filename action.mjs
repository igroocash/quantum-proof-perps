import { keccak_256 } from '@noble/hashes/sha3.js'

// Public synthetic values for a HyperEVM USDC payout authorization.
export const withdrawal = {
  domain: 'IGROO_ACTION_V1',
  chainId: 999n,
  account: '0x1111111111111111111111111111111111111111',
  nonce: 17n,
  validUntil: 2_000_000_000n,
  kind: 2,
  recipient: '0x2222222222222222222222222222222222222222',
  amount: 2_000_000n,
}

function word(value) {
  return Buffer.from(BigInt(value).toString(16).padStart(64, '0'), 'hex')
}

export function signingPreimage(action) {
  const payload = Buffer.concat([word(action.recipient), word(action.amount)])
  // Static Solidity ABI encoding gives each field one 32-byte word.
  // Types are bytes32, uint256, address, uint256, uint64, uint8, bytes32.
  return Buffer.concat([
    keccak_256(Buffer.from(action.domain, 'utf8')),
    word(action.chainId),
    word(action.account),
    word(action.nonce),
    word(action.validUntil),
    word(action.kind),
    keccak_256(payload),
  ])
}
