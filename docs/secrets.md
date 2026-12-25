# The village's secrets

**Spoilers.** Nobody in the game is told that any of this exists. It is more fun to stumble on it, so stop
reading here unless you look after the code or have given up looking.

Everyone in the realm sees each of these happen, except the scarecrow's.

- **The duck's revenge.** When one hero has skipped ten stones at the pond, the duck comes ashore and follows them
  about for a minute, quacking. Then it goes home, and can't be provoked again for another minute.
- **The last tree.** When the last tree is felled, its spirit rises, scolds the party and grows the whole forest
  back. Broken rocks stay broken. The border forest, which can't be cut, doesn't count.
- **The midnight gong.** Ring the gong while every lamp post is out and a ghost drifts across the square, at most
  once every minute and a half.
- **The scarecrow** turns its head to watch you and blinks, but only while no other hero is near. Nobody else sees it.
- **The sword in the stone.** Any rock may hold it (about one in eight), and there is one in a realm. It stays where it was found.
  Stand by it and press SPACE to pull (E does too, except in the lair, where E is for the board). About one pull in twenty
  brings it out, and whoever does it wears a crown in that realm from then on.
- **The campfire song.** When everyone in the realm (at least three) stands still round the fire for two seconds, with
  someone on every side of it, they sing: the music changes, if it is on, and they sway until someone walks off.
- **The conga.** Three heroes or more who wind about in single file for four seconds dance, in paper hats, until the
  line breaks. Going straight somewhere never counts, however neatly: the way must be half as long again as it need be.
- **The full round.** When everyone in the realm (at least three) holds a beer and all of them toast within five
  seconds, the barkeep joins in, and the bar is hung with bunting until the stage ends.
- **The whispers.** Glitch text, in any box, makes a cultist of whoever typed it, for the rest of the retro.

Nobody sings or dances in the Adventure, where the party is talking, and there are fifteen seconds between songs, and
between congas. Someone who has just arrived is not counted until they take a step or order a beer, or for twenty seconds.
A song or a conga waits six seconds for someone whose connection dropped.

## For whoever looks after the code

The server decides all of it but the scarecrow: see "secrets" in `server/index.ts`. How things move is in
`client/src/secrets.ts`, who sings and dances is worked out in `server/revels.ts`, and the pictures are in `client/src/sprites.ts`. The tests start the server with `LUCK` (a
fixed roll from 0, the luckiest, up to 1) and `DUCK_MS` (how long the duck stays ashore, and rests); leave both unset otherwise.
