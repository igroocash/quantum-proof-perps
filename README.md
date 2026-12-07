# Igloo Quantum Proof

Igloo's **Quantum proof** authorization protects specific actions of the HyperEVM vault that controls the user's native USDC. The user's separate Hyperliquid trading wallet uses standard ECDSA signatures for its allocated funds, orders and trading settings.

## Signature paths

```text
                         STANDARD WALLET          IGLOO QUANTUM PROOF
Signature scheme         ECDSA / secp256k1        ML-DSA-44 / FIPS 204
Hardness foundation      Curve discrete log      Module lattices
Signature encoding      r || s || v   65 B       ML-DSA        2,420 B
Verification             HyperCore Exchange       HyperEVM vault
Replay control           Per-signer nonces        Per-vault nonce + expiry
```

The vault verifies the owner's 2,420-byte ML-DSA-44 signature against the registered public-key data. ML-DSA is the module-lattice signature standard in NIST FIPS 204. The owner signs a commitment to the exact action, including its nonce, a sequence number used once. Even a changed amount or recipient yields different signed bytes. [NIST FIPS 204](https://doi.org/10.6028/NIST.FIPS.204) | [Hyperliquid signing](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/signing) | [Hyperliquid nonces](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/nonces-and-api-wallets)

```text
domain | chain | vault | nonce | expiry | kind | keccak256(payload)
  -> Ethereum ABI encoding -> ML-DSA-44 verification -> vault execution

Vault order or cancellation -> CoreWriter -> HyperCore
Vault allocation -> exact USDC amount and verified trading wallet
Vault withdrawal -> HyperEVM native USDC -> exact signed wallet payout
Vault key rotation -> current-key approval + replacement-key proof
Separate wallet order, leverage or margin -> standard Hyperliquid signing
```

The permissionless key publisher stores immutable public-key data at a predictable `CREATE2` address. The factory verifies the owner's signed creation request before registering a vault. Publishing the public-key data and creating the vault are separate transactions. A gas-only relayer can submit the signed vault action. HyperCore executes trading actions, and the final wallet payout is confirmed by the exact native USDC transfer on HyperEVM. [Contracts and deployment records](https://github.com/igroocash/igloo-contracts)

The browser generates the owner key and restores it from an encrypted `.txt` backup. Backup version 1 encrypts the seed with AES-256-GCM using a random salt and nonce, and derives the encryption key from the password with PBKDF2-SHA-256. Igloo uses the private key locally to sign the reviewed action. Published data contains the public key representation used for verification.

## Telegram pairing and draft review

Pairing and draft review have been tested locally. On the Igloo website, the registered vault key makes an ML-DSA-44 proof and the exact trading wallet makes an EIP-191 signed-message proof over the same challenge. The three-minute grant can be used once. The challenge binds the chain, Igloo app, vault, wallet, Telegram user, permissions, expiry and unique challenge. Unlinking or vault-key rotation ends the link. Reconnecting replaces it. [EIP-191](https://eips.ethereum.org/EIPS/eip-191)

```text
Telegram /connect -> Igloo website -> ML-DSA-44 + EIP-191 -> linked session
Linked session -> account reads and exact market or limit drafts
Draft -> Igloo website review -> separate wallet signature -> HyperCore
```

## Elysium revenue preview

Four reusable runtimes are deployed and finalized on Elysium mainnet, chain ID 99901. They are the Keccak helper, ML-DSA-44 verifier, key publisher and League of Entropy drand verifier. The staking, draw, revenue splitter and buyback contracts are token-bound and prelaunch. Staking is closed. [Elysium deployment record](https://github.com/igroocash/igloo-contracts/blob/main/deployments/elysium-mainnet.json)

The token-bound design uses Relay to bridge collected Hyperliquid builder fees into native HYPE on Elysium. Attributed Montra creator fees from the Igloo token enter separately. The splitter verifies a source-specific ML-DSA authorization for the exact chain, splitter, deposit, source, payer, amount, receipt ID and expiry. On Relay deliveries, the call emits the payment marker and credits the received amount together. A receipt can fund the split once.

```text
Confirmed revenue -> 50% Igloo treasury | 20% buyback and burn
                  -> 24% regular staking |  6% one-winner draw

72 hours -> 288 snapshots at 15-minute intervals -> fixed stake and pool
          -> prescribed drand evmnet round -> onchain BLS check -> one winner
```

Regular rewards use each wallet's share of the total average stake, including zero-balance snapshots in the average. Draw weight starts at 1 and uses average stake, occupied snapshots and lock term to add bonuses up to a 1.45 weight cap. The funded pool and eligibility inputs are fixed at the cutoff before the prescribed beacon round. The Elysium verifier checks the League of Entropy beacon's classical BLS signature on BN254 and derives the draw randomness from the verified signature. [drand evmnet](https://docs.drand.love/developer/)

## Verification

```text
CHECK                           ORIGINAL            CHANGED
Withdrawal authorization        ACCEPT              REJECT  (8 mutations)
Mainnet BTC cancellation        ACCEPT              REJECT  (1 byte)
```

Run the synthetic withdrawal comparisons with Node.js 24.6 or later in the 24.x series.

```sh
npm ci
npm test
```

Recheck the finalized HyperEVM transaction that forwarded the BTC cancellation. This read-only command compares the exact transaction and forwarding event, then asks the deployed verifier to check the original signature against the original and altered messages.

```sh
node scripts/verify-mainnet.mjs
```

[Mainnet transaction](https://hyperevmscan.io/tx/0x5cde5253f0d010216295843b943ff33e594fb0c6dd03f18cad4f53d46a96bc4f) | [Recorded evidence](evidence/observations.tsv)

© 2026 Igloo. [Attribution](NOTICE.md)
