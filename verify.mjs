import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ml_dsa44 } from '@noble/post-quantum/ml-dsa.js'
import { signingPreimage, withdrawal } from './action.mjs'

const original = signingPreimage(withdrawal)
assert.equal(original.length, 224)
// Reference checksum produced by Igloo's action encoder for this fixture.
const referenceChecksum = 'd2faee3e9ba4549590f700921400ace9bc52afaead84c3ffe34ae83a3cddade4'
const checksum = createHash('sha256').update(original).digest('hex')
assert.equal(checksum === referenceChecksum, true, 'Igloo action encoding differs from the reference')

const cases = [
  ['unchanged action', true, original],
  ...[
    ['domain', { domain: 'IGROO_ACTION_V2' }],
    ['chain ID', { chainId: 998n }],
    ['account', { account: '0x3333333333333333333333333333333333333333' }],
    ['nonce', { nonce: withdrawal.nonce + 1n }],
    ['expiry', { validUntil: withdrawal.validUntil + 1n }],
    ['kind', { kind: 1 }],
    ['recipient', { recipient: '0x4444444444444444444444444444444444444444' }],
    ['amount', { amount: withdrawal.amount + 1n }],
  ].map(([name, change]) => [name, false, signingPreimage({ ...withdrawal, ...change })]),
]

// This fixed seed and all-zero signing entropy are public synthetic data.
const seed = createHash('sha256').update('igloo-quantum-proofs/synthetic-only/v1').digest()
const { publicKey, secretKey } = ml_dsa44.keygen(seed)
let signature
try {
  signature = ml_dsa44.sign(original, secretKey, { extraEntropy: new Uint8Array(32) })
} finally {
  secretKey.fill(0)
  seed.fill(0)
}
assert.equal(publicKey.length, 1312)
assert.equal(signature.length, 2420)

// SubjectPublicKeyInfo prefix for a 1,312-byte ML-DSA-44 public key.
const spki = Buffer.concat([Buffer.from('30820532300b06096086480165030403110382052100', 'hex'), publicKey])
const nativeKey = createPublicKey({ key: spki, format: 'der', type: 'spki' })
assert.equal(nativeKey.asymmetricKeyType, 'ml-dsa-44')

function checkCases(engine, verify) {
  for (const [name, expected, message] of cases) {
    assert.equal(message.equals(original), expected, `${name}: signed bytes`)
    assert.equal(verify(message), expected, `${engine}: ${name}`)
  }
  console.log(`${engine}: 9 cases, 1 accepted and 8 rejected`)
}

checkCases('Noble ML-DSA-44', message => ml_dsa44.verify(signature, message, publicKey))
checkCases('Node crypto (OpenSSL)', message => verifySignature(null, message, nativeKey, signature))

if (process.argv.includes('--openssl4')) {
  const openssl = process.env.OPENSSL_BIN || 'openssl'
  const options = { encoding: 'utf8', timeout: 5_000, maxBuffer: 16 * 1024 }
  const version = spawnSync(openssl, ['version'], options)
  assert.equal(version.status === 0 && /^OpenSSL 4\./.test(version.stdout), true, 'OpenSSL 4 is required on PATH')
  const directory = mkdtempSync(join(tmpdir(), 'igloo-proof-'))
  try {
    const keyPath = join(directory, 'public.der')
    const signaturePath = join(directory, 'signature.bin')
    const messagePath = join(directory, 'message.bin')
    writeFileSync(keyPath, spki)
    writeFileSync(signaturePath, signature)
    checkCases('OpenSSL 4 CLI', message => {
      writeFileSync(messagePath, message)
      const result = spawnSync(openssl, [
        'pkeyutl', '-verify', '-pubin', '-keyform', 'DER', '-inkey', keyPath,
        '-sigfile', signaturePath, '-in', messagePath,
      ], options)
      if (result.status === 0 && !result.error) return true
      assert.equal(result.status === 1 && !result.error && /signature verification failure/i.test(result.stdout),
        true, 'OpenSSL could not complete signature verification')
      return false
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
