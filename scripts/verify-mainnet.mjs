import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { keccak_256 } from '@noble/hashes/sha3.js'

const rpcUrl = 'https://rpc.hyperliquid.xyz/evm'
const responseLimit = 192 * 1024
const vector = JSON.parse(readFileSync(new URL('../vectors/mainnet-cancel.json', import.meta.url), 'utf8'))

function hex(value, size) {
  assert.equal(typeof value, 'string')
  assert.match(value, /^0x[0-9a-fA-F]+$/)
  assert.equal(value.length, 2 + size * 2, 'Unexpected hex data length.')
  return value.slice(2).toLowerCase()
}

const word = (value) => BigInt(value).toString(16).padStart(64, '0')
const hash = (bytes) => Buffer.from(keccak_256(bytes)).toString('hex')
const selector = (label) => hash(Buffer.from(label)).slice(0, 8)
const addressWord = (address) => hex(address, 20).padStart(64, '0')

function abiBytes(bytes) {
  const length = bytes.length / 2
  return word(length) + bytes.padEnd(Math.ceil(length / 32) * 64, '0')
}

async function rpc(method, params, signal) {
  const response = await fetch(rpcUrl, {
    method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  if (!response.ok || !response.body || Number(response.headers.get('content-length') ?? 0) > responseLimit) {
    await response.body?.cancel().catch(() => {})
    throw new Error('HyperEVM read failed.')
  }
  const reader = response.body.getReader()
  const chunks = []
  let bytes = 0
  try {
    for (let index = 0; index < 512; index++) {
      signal.throwIfAborted()
      const next = await reader.read()
      if (next.done) {
        const reply = JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'))
        assert.equal(reply.id, 1)
        assert.ok(reply.result !== null && reply.result !== undefined && reply.error === undefined, 'Missing HyperEVM result.')
        return reply.result
      }
      bytes += next.value.length
      assert.ok(bytes <= responseLimit, 'HyperEVM response exceeded the byte limit.')
      chunks.push(next.value)
    }
    throw new Error('HyperEVM response exceeded the chunk limit.')
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function main() {
  assert.equal(vector.chainId, 999)
  assert.ok(Number.isSafeInteger(vector.blockNumber) && vector.blockNumber > 0)
  const account = hex(vector.account, 20)
  const txHash = hex(vector.transactionHash, 32)
  const verifier = hex(vector.verifier, 20)
  const keyBlobWord = addressWord(vector.keyBlob)
  const payload = hex(vector.payload, 68)
  const signature = hex(vector.signature, 2420)
  const preimage = hex(vector.preimage, 224)
  const [domain, chainId, vaultWord, nonce, expiry, kind, payloadHash] = preimage.match(/.{64}/g)
  assert.equal(domain, hash(Buffer.from('IGROO_ACTION_V1')))
  assert.equal(chainId, word(999))
  assert.equal(vaultWord, addressWord(vector.account))
  assert.equal(kind, word(1))
  assert.equal(payload.slice(0, 8), '0100000b')
  assert.equal(payloadHash, hash(Buffer.from(payload, 'hex')))
  assert.ok(BigInt('0x' + expiry) > 0n && BigInt('0x' + expiry) < 2n ** 64n)

  const signal = AbortSignal.timeout(15000)
  const [chain, finalized, tx, receipt, block] = await Promise.all([
    rpc('eth_chainId', [], signal),
    rpc('eth_getBlockByNumber', ['finalized', false], signal),
    rpc('eth_getTransactionByHash', [vector.transactionHash], signal),
    rpc('eth_getTransactionReceipt', [vector.transactionHash], signal),
    rpc('eth_getBlockByNumber', ['0x' + vector.blockNumber.toString(16), false], signal),
  ])
  assert.equal(BigInt(chain), 999n)
  assert.ok(BigInt(finalized.number) >= BigInt(vector.blockNumber))
  assert.equal(BigInt(block.number), BigInt(vector.blockNumber))
  assert.ok(block.transactions.some((candidate) => hex(candidate, 32) === txHash))
  assert.equal(hex(tx.hash, 32), txHash)
  assert.equal(hex(receipt.transactionHash, 32), txHash)
  assert.equal(hex(tx.blockHash, 32), hex(block.hash, 32))
  assert.equal(hex(receipt.blockHash, 32), hex(block.hash, 32))
  assert.equal(hex(tx.to, 20), account)
  assert.equal(receipt.status, '0x1')
  const actionTail = abiBytes(payload)
  const execute = selector('execute(uint8,bytes,uint256,uint64,bytes)') +
    kind + word(160) + nonce + expiry + word(160 + actionTail.length / 2) + actionTail + abiBytes(signature)
  assert.equal(tx.input.toLowerCase(), '0x' + execute, 'Original signed vault calldata differs.')

  const actionHash = '0x' + hash(Buffer.from(preimage, 'hex'))
  const eventTopic = '0x' + hash(Buffer.from('CoreActionForwarded(bytes32,uint256,uint24)'))
  const events = receipt.logs.filter((log) => log.address.toLowerCase() === '0x' + account &&
    log.topics.length === 4 && log.topics[0] === eventTopic && log.topics[1] === actionHash &&
    log.topics[2] === '0x' + nonce && log.topics[3] === '0x' + word(11))
  assert.equal(events.length, 1, 'Original cancellation event differs.')

  const changedByte = preimage.endsWith('00') ? '01' : '00'
  const changed = preimage.slice(0, -2) + changedByte
  const verify = (message) => {
    const messageTail = abiBytes(message)
    const data = '0x' + selector('verify(address,bytes,bytes)') +
      keyBlobWord + word(96) + word(96 + messageTail.length / 2) + messageTail + abiBytes(signature)
    return rpc('eth_call', [{ to: '0x' + verifier, data }, 'latest'], signal)
  }
  const [accepted, rejected] = await Promise.all([verify(preimage), verify(changed)])
  assert.equal(accepted, '0x' + word(1), 'Original signature did not verify.')
  assert.equal(rejected, '0x' + word(0), 'Changed message was accepted.')
  console.log('Finalized BTC cancellation. Original signature accepted. Changed message rejected.')
}

main().catch((error) => {
  console.error(error instanceof assert.AssertionError ? 'Mainnet proof assertion failed.' : 'Mainnet proof could not be completed.')
  process.exitCode = 1
})
