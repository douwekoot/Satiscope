# Draft FRM issue: power switches all report Priority -1 (not posted)

**Title:** `getSwitches`: every Power Switch and Priority Power Switch reports `Priority: -1`

**Environment:** Satisfactory (version: fill in), Ficsit Remote Monitoring (version: fill in), Windows.

**What happens:** `GET /getSwitches` returns `Priority: -1` for every switch in my world, including Priority Power Switches
that have a priority set in the game (1 to 8, shown in the switch's UI).

**Expected:** Plain Power Switches report -1 (no priority); Priority Power Switches report their priority value.

**Why it matters:** Clients cannot tell a Priority Power Switch from a plain one, nor which load sheds first.

**To reproduce:** place a Priority Power Switch, set its priority to 3, call `/getSwitches`, read `Priority`.

**Attach:** one anonymised `/getSwitches` response (remove the auth token and any world name you don't want public).
