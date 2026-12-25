---
title: "AZL roll cage"
canonical: https://azzle.org/docs/roll-cage.html
---

# AZL roll cage

    Minimal, non-custodial governance cage for AzlEthTwapAdapter on Base mainnet (chain 8453). Anyone can call roll() when the pool is healthy, so reference rolls do not wait on a Safe transaction.

![AZL roll cage](/docs/diagrams/roll-cage.svg)

Live: Safe → cage → TWAP adapter. The observation oracle feeds three health gates; canRoll() then permissionless roll().

      For humans

        The delayed AZL/ETH reference used by the USD oracle used to need a Safe owner to roll it. The roll cage owns the TWAP adapter and lets keepers (or anyone) call roll() as soon as the adapter’s own health checks would pass. The Treasury Safe can still pause permissionless rolls and reclaim ownership.

      ## Addresses (Base mainnet)

           Contract  Address

             `AzlRollCage`
             [0xa81Cf1394d854b413B26198b05fcc38b89a5723C](https://basescan.org/address/0xa81Cf1394d854b413B26198b05fcc38b89a5723C)

             `AzlEthTwapAdapter` (owned by the cage)
             [0xdBF2F47386Abb343b5c7C1613EFfec4F8Ae341B8](https://basescan.org/address/0xdBF2F47386Abb343b5c7C1613EFfec4F8Ae341B8)

             `AzlV4ObservationOracle`
             [0xA6EbECbe792c00D0b42a16B790Ab9fE356654C0A](https://basescan.org/address/0xA6EbECbe792c00D0b42a16B790Ab9fE356654C0A)

             Treasury Safe (2-of-3)
             [0xB459145b74Ca4B198f73C0d573a161e85CA76D27](https://basescan.org/address/0xB459145b74Ca4B198f73C0d573a161e85CA76D27)

      Ownership of the TWAP adapter was handed from the Treasury Safe to the cage. The cage never calls record() on the observation oracle / that remains a separate keeper duty. See Become an AZL Oracle Keeper.

      ## Permissionless roll()

      roll() is permissionless. It only succeeds while the pool is healthy:

        - A 2-hour TWAP is available (oracle epoch with at least 2 hours of observations; record gap max 900 seconds).

        - Spot is within 953 ticks (about 10%) of the 2-hour TWAP.

        - Active liquidity is at or above the minimum.

      canRoll() is a non-reverting view for keepers: check it before sending a roll transaction.

      ## Safe controls and defaults

           Parameter  Default  Notes

            `minAge`  Removed  No manual downtime after large moves
            `cooldown`  `0` (disabled)  Safe-settable up to 6 days
            `maxTickMove`  `0` (disabled)  Safe-settable
            `paused`  `false`  Safe can pause; blocks `roll()`, not Safe `forceRoll()`

      Emergency reclaim: the Safe calls cage.returnOwnership(treasurySafe), then adapter.acceptOwnership().

      ## First self-roll

      First self-roll: 25.12.2026 00:45 CET. Reference tick moved 197378 → 198151. Triggered by a keeper cron; no human in the loop.

      ## Keeper hint

      After a successful oracle record(), a keeper can call canRoll() and, when true, roll(). Typical automation also checks adapter readiness and reference age (for example, roll when not ready or when the reference is at least five days old). The cage does not record observations itself.

```
function canRoll() view returns (bool)
function roll()
```

      Related: Oracle keeper · Contracts · AzlEthTwapAdapter source.
