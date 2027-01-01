# Bugs

One list for every bug found while playing or testing. Douwe and agents add to it. Newest first.

Format: `- date | area | what | status`. Status is `open`, `fixing`, `fixed <commit>` or `wontfix`.
Fixed bugs leave the list once they are confirmed. Fixes nobody has tried on Windows and partly fixed bugs stay; git history has the rest.

- 2027-01-01 | Fluids | The buffer list showed an arrow without the time until empty or full that the mock-up has | fixed, checked with data recorded from the game
- 2027-01-01 | Progression (mod) | Tier 9 showed open while Space Elevator Phase 4 was still being delivered | fixed, not yet tried in the game
- 2027-01-01 | Progression (mod) | Alternate recipes read "Alternate: …", named the recipe as their product and listed Inflated Pocket Dimension twice | fixed, not yet tried in the game
- 2027-01-01 | Inventory (mod) | The Dimensional Depot listed items it held none of | fixed, not yet tried in the game
- 2027-01-01 | Inventory | Read from a save, the FICSIT Coupon had no Depot limit | fixed, not yet tried with a save
- 2027-01-01 | Map (save) | Read from a save, belts and pipes added by mods are missing from the map (10 belts and 84 pipes in the test copy) | open
- 2027-01-01 | Players (mod) | After loading a world from inside the game, two players called Player showed as 258. Seen after a load by the test hook, not checked with the game menu | open
- 2027-01-01 | Progression | From a save, milestones never started showed no cost | fixed, checked from a save
- 2027-01-01 | Map | An area card gives three machine counts: the title counts extractors, the Machines list leaves them out and the floors count generators too | open
- 2027-01-01 | Inventory | The page opened on the first character, who can be offline with an empty inventory | fixed, checked from a save
- 2027-01-01 | Progression | Alternate recipes without a tier read Tier 0 | fixed, checked from a save
- 2027-01-01 | Progression, Inventory | Hard Drive and FICSIT Coupon had no icon, and from a save the coupon was called Resource Sink Coupon | fixed, checked from a save
- 2027-01-01 | Fluids | Full buffers showed more than they hold, such as 2,420 of 2,400 m³ | fixed, checked from a save
- 2027-01-01 | Installer | An install from before the slug, Mercer Sphere and Somersloop map icons were added never downloaded them | fixed, not yet tried with an installer
- 2027-01-01 | Overview | Factories tiles showed orange for machines the count beside them called producing | fixed
- 2027-01-01 | Demo | Power page: production, capacity, consumption and consumption by area contradicted each other | fixed
- 2027-01-01 | Power | Production summed only the generators, leaving out the Alien Power Augmenter and mod power buildings; it now shows the grid's own figure. Tried in the game on 2027-01-01: that figure holds the boost (capacity and production, +10% unfuelled, +30% fuelled, paused or not) | fixed
- 2027-01-01 | Power | From a save, Production and Capacity left out the Alien Power Augmenter's boost; it is now worked out from the Augmenters on the grid and their fuel | fixed
- 2027-01-01 | Power | The Alien Power Augmenter and mod power buildings are not in the Generators table, so its rows could add up to less than Production; an Other sources row holds the difference | fixed
- 2027-01-01 | Map | Show on map of a vehicle or drone drew no marker while the Vehicles layer was off | fixed
- 2027-01-01 | Transport | A drone port without a drone, and an unpowered truck station with fuel, had the green-light tick | fixed
- 2027-01-01 | Map | A train's card and menu said Open in Trains for the Transport page | fixed
- 2026-12-31 | Fluids (mod) | Valves were counted as pumps without power | fixed, checked on the running game
- 2026-12-31 | Fluids (mod) | With many pumps the lists covered the problem drawing | fixed, checked on the running game
- 2026-12-31 | Fluids | A world without pipes said the data could not be loaded | fixed, checked with a test
- 2026-12-31 | Transport (phone) | The Name column is too narrow and breaks names such as Train 7 mid-word | fixed, not yet tried on a phone
- 2026-12-31 | Game mod | Switching Look for updates off did not stop mod downloads until Satiscope restarted | fixed, not yet tried on Windows
- 2026-12-31 | Sharing (satiscope.app) | A friend link could send changes without limit, using up the relay's free quota | fixed, on the relay since 2026-12-31, checked there with a throwaway share
- 2026-12-31 | AWESOME Sink (FRM) | The way to the next coupon showed as 1% where it was 99.6% | fixed, not yet tried with FRM
- 2026-12-31 | Sharing (satiscope.app) | With sharing off, or a removed link, the page stayed on its loading screen | fixed, not yet tried with a friend
- 2026-12-31 | Progression | Read from a save, Magnetic Field Generator and Assembly Director System swapped their delivered counts | fixed, not yet tried with a save
- 2026-12-31 | Live data (mod) | A slow update could put trains, players and vehicles back where they were and record wrong truck round trips | fixed, not yet tried in the game
- 2026-12-31 | Map (mod) | A belt, pipe or cable built while the map lines reloaded stayed off the map | fixed, not yet tried in the game
- 2026-12-31 | Sharing (satiscope.app) | A link removed while sharing was off kept the keys that open later data | fixed, on the relay since 2026-12-31, not yet tried there
- 2026-12-31 | Sharing (satiscope.app) | Anyone with a share's name could keep its PC and friends from connecting | fixed, on the relay since 2026-12-31, not yet tried there
- 2026-12-31 | Mod (Linux) | A deleted or older clean-up script was never written again | fixed, not yet tried on real Linux
- 2026-12-31 | Tabs (game test 1) | "The icons still dont work, even when max amount of favs is selected" (Douwe's note; read as the Dashboard figure icons, which showed only when the names did not fit) | fixed: the icons now always show, not yet confirmed by Douwe
- 2026-12-29 | Sharing | Links didn't open: Cloudflare publishes new tunnel addresses up to 20 minutes late, and the app showed the link as working | the app now waits for the address, not yet tried on Windows; the delay itself is Cloudflare's (cloudflared issue 1835)
- 2026-12-25 | Installer | Shortcuts and automatic start you switched off stayed after installing again | fixed in the 2026-12-25 audit, not run on Windows
- 2026-12-25 | Desktop | No Windows notification while the Satiscope window was behind the game | fixed in the 2026-12-25 audit, not run on Windows
- 2026-12-25 | Desktop | Opening Satiscope just as autostart did could end in an error about the port | fixed in the 2026-12-25 audit, not run on Windows
- 2026-12-25 | Installer | Installing again reset an FRM address on another PC | fixed in the 2026-12-25 audit in part: host stays; world, window and map port still come from the installer's memory
- 2026-12-25 | Installer | The installer said FRM's port was blocked when the rule had failed | fixed in the 2026-12-25 audit, not run on Windows
- 2026-12-25 | Timeline, Analytics | With a long history these pages made the companion stand still every 30 s | fixed in the 2026-12-25 audit in part: All still reads everything, now once instead of twice and every 5 min
- 2026-12-25 | Predicted speed | A nuclear plant made no waste, so everything after it read 0% | fixed in the 2026-12-25 audit; Flow from a save still shows no waste
- 2026-12-22 | Autostart | The watcher asked FRM for data every 15 s beside the companion | fixed, not yet tried on Windows
- 2026-12-22 | Desktop app | Quit Satiscope completely also closed other Node and Electron programs | fixed, not yet tried on Windows
- 2026-12-22 | Areas | Work data moved to another factory when one outgrew the other | fixed, not yet tried on Windows
- 2026-12-22 | Work board | Edits lost on a world switch, a stale page or a friend's save at the same moment | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | Switching sharing off left the tunnel running and links dead | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | A tunnel that failed to start showed no error | fixed, not yet tried on Windows
- 2026-12-22 | Live data | First data after a world switch carried the old world's name | fixed, not yet tried on Windows
- 2026-12-22 | Sharing | One dropped request showed friends Sharing stopped until Try again | fixed, not yet tried on Windows
