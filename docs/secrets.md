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
- **One beer too many.** Whoever drains a fifth beer to the last sip (and a tenth, and so on) sways as they walk and hiccups
  for thirty seconds. Beers that went flat or were cleared away don't count. It is only a look: they go exactly where
  they are steered. A reload is no cure, but a duel is.
- **The old code.** Press up, up, down, down, left, right, left, right, B, A and your hero is a chicken for thirty
  seconds, and can't be one again for thirty more. It is only a look. It can't be done in a duel, and a duel ends it.
- **Famous names.** Gandalf wears a grey hat (unless he has won the crown), and Arthur brings out the sword at the first
  pull. Capitals, spaces and punctuation in the name don't matter, and it goes by the name the hero has now.
- **"It works on my machine".** A monster whose card says so, in any capitals or punctuation, wears a tiny hard hat when
  it stands in the arena, and so does a pack with such a card in it. The card's words at that moment decide; the name of
  a pack does not count.
- **Secret awards.** These join the Tavern Tales when someone has earned them, and are settled with the rest at the Chronicle:
  - *Pacifist*: was in the realm while a living monster stood in the arena, and never struck one. Pledging a quest
    against a monster strikes it.
  - *Afraid of the Dark*: lit six lamps or more, and at least twice as many as anyone else. It takes the place of the
    Lamplighter, which goes to whoever lit the most when nobody is that far ahead.
  - *Once and Future Hero*: pulled the sword from the stone.
  - *Fowl Play*: provoked the duck the most times.
  - *Head of the Conga*: led the most congas, counted by who was in front as the dance began.
- **The whispers.** Glitch text, in any box, makes a cultist of whoever typed it, for the rest of the retro.

Nobody sings or dances in the Adventure, where the party is talking, and there are fifteen seconds between songs, and
between congas. Someone who has just arrived is not counted until they take a step or order a beer, or for twenty seconds.
A song or a conga waits six seconds for someone whose connection dropped.
The tipsy only sway in the Adventure, without a hiccup, and do neither while the dragon is there. With reduced motion
they don't sway, and hiccup less often.
A dancer whose steps arrive late keeps their place in the line for a second or so.

## For whoever looks after the code

The server decides all of it but the scarecrow and the hard hat, which every page works out from the cards: see "secrets" in `server/index.ts`. How things move is in
`client/src/secrets.ts`, with the old code and the words that earn a hard hat. Who sings and dances is worked out in
`server/revels.ts`, famous names in `server/heroes.ts`, the awards in `client/src/ui.ts`, and the pictures are in
`client/src/sprites.ts`. The tests start the server with `LUCK` (a fixed roll from 0, the luckiest, up to 1), `DUCK_MS`
(how long the duck stays ashore, and rests), `CHICKEN_MS` (the same for a chicken), `TIPSY_MS` (how long a
hero is tipsy) and `BEER_MS` (how long a beer stays fresh); leave them unset otherwise.
