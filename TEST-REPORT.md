# Test report

What was tested: `main` at `1e0aa25`, then the same game with the fixes below.
Branch: `claude/charming-brahmagupta-ub7pe0`.

Everything ran against servers started for the test on their own ports, with temporary
save folders. The live site was not touched. All browsers were muted.

**Result:** 12 bugs in the game and one in its tests were found and fixed, and several texts made clearer. On the final code
the build passes, so do all 92 tests, and two full retros of 15 players ran without a fault.
Six smaller things are still open.

## Contents

1. [Bugs found and fixed](#1-bugs-found-and-fixed)
2. [Clarity](#2-clarity)
3. [Checklist](#3-checklist)
4. [The 15-player retros](#4-the-15-player-retros)
5. [Still open](#5-still-open)
6. [Suggestions for the owner](#6-suggestions-for-the-owner)
7. [Not tested](#7-not-tested)

## 1. Bugs found and fixed

Each was reproduced before it was fixed. "Test" says whether the fix has an automated
test in `npm test`; the others were checked in a browser with the scripts in `qa/`.

### Affecting a retro in progress

**1. Boxes froze in Safari after dragging a card** (`a18a9d2`; browser check)
- *Reproduce:* in a WebKit browser, drag one card onto another in the Muster. The group doesn't appear, and nothing else updates, until the next click.
- *Cause:* boxes wait to redraw while the mouse button is down, so that a press isn't lost. WebKit says nothing about the button being let go once a drag has begun.

**2. The Adventure used an old list of topics** (`d47fa9d`; test)
- *Reproduce:* reach the Adventure, step back, add, burn, group or vote differently, then go forward by way of the Chronicle. New cards had no turn, burnt ones left gaps, and votes counted for nothing in the order.
- *Cause:* the order was only cleared on some of the ways back.

**3. A lost connection could go unnoticed for minutes** (`bdf04d3` server, `9cf72ba` and `7f2d7e8` browser; test for the server)
- *Reproduce:* cut the network without closing the connection, as a laptop does when its wifi goes. The hero stayed "here" (still so after 45 seconds). If that was the GM, nobody could take the staff. The player's own page showed only a short notice, then nothing, while what they did went nowhere.
- *Cause:* neither side checked that the other was still there.
- *Now:* the server drops a silent hero after about 20 seconds. The page notices in about 10, and says so for as long as it lasts.

**4. The keyboard couldn't press buttons** (`30ac122`; browser check)
- *Reproduce:* Tab to a button and press Space or Enter. The hero attacked instead, or focus was lost whenever anyone else did something, because the box was redrawn.
- *Cause:* the game took the keys first, and a redraw threw away the button in use.

**5. Boxes stopped updating after a right click** (`168ae75`; browser check)
- *Reproduce:* right-click a box and dismiss the menu. Nothing in it changed until the next left click.
- *Cause:* the same wait as in bug 1, begun by any mouse button.

### Affecting anonymity

**6. A mood stone could be traced to its owner** (`b55c8de`; test)
- *Reproduce:* read the raw messages in the browser's developer tools. Each hero's tally of stones dropped, and who made each splash, were sent to everyone. With the totals changing at the same moment, that says who dropped what.
- *Cause:* the tally was sent with the other numbers. It now waits for the Chronicle, and the splash carries no name.

Nothing else in the messages gives away who wrote a card or how anyone voted.

### Wrong information on the screen

**7. A card dragged from one group to another left things behind** (`033deca`; test)
- *Reproduce:* name a pack of two, then drag one card to another group. The card left alone kept the old group name as its title. After stepping back from the Adventure, a shrunken pack also kept its old hit points.
- *Cause:* only **Split** tidied up after itself; dragging took another path.

**8. A proposal stayed "accepted" after its quest was removed** (`8e41038`; test)
- *Reproduce:* accept a proposed quest, then remove it from the log.

**9. An action vanished from its topic after grouping** (`4f3f8ba`; test)
- *Reproduce:* pledge a quest on a card, step back to the Muster and put that card into a group. The Chronicle no longer showed the action under its topic. It was still in the list of actions.

**10. The staff could be taken silently** (`02221a3`; test)
- *Reproduce:* while the GM is away, take the staff. Nobody was told, although handing it over is announced.

**11. A big party pushed its list off the screen** (`8ed8a75`; browser check)
- *Reproduce:* 35 heroes at 1366x768. The list ran under the GM's buttons. On a tablet, the buttons also squeezed the names away to nothing. It now scrolls, and stays where it was scrolled to.

**12. Joining a realm with a damaged GM name was never answered** (`a85b239`; test)
- *Reproduce:* only by editing a save by hand. The join is now refused like any other damaged save, and the file is left alone.

### In the tests

**13. One of the tests failed now and then** (3 of 8 full runs; 10 of 10 pass since) (`46b8761`)
- *Reproduce:* run `npm test` several times. "the Game Master can hand the staff to a hero who is here" sometimes fails.
- *Cause:* it looked for a hero in the last thing the departed GM had seen, which could be from before that hero arrived. The game itself was right.

## 2. Clarity

Every stage was looked at in screenshots, as a first-time player and as a first-time GM.

| Unclear | Now | Commit |
| --- | --- | --- |
| The Gather didn't say where to go or which question belongs where | The banner gives the three places, their directions and their questions | `5759bff`, `a597d71` |
| The Tribute didn't say what coins are worth or how to take one back | The banner says both | `5759bff` |
| With a board open, the hint still offered to open it | "E — write a card" | `5759bff` |
| Others' cards in the Gather were hard to read | A little darker, still plainly dimmed | `5759bff` |
| Naming a group hid the first card's own text | It stays in sight | `ee9a47f` |
| An accepted proposal still offered "Accept" | "+ Pledge another quest (optional)" | `75075a0` |
| "Trying to reconnect" vanished after three seconds | It stays until the connection is back, and the join form says when the server doesn't answer | `9cf72ba` |
| The two lines of a topic's label touched | Room between them | `0131019` |

The README matches the game. The new notices were added to it (`447ed49`).

## 3. Checklist

**Passed**: worked from the start. **Fixed**: works now (bug number). **Open**: see section 5.
**Not tested**: see section 7.

### Joining and identity
| Check | Result |
| --- | --- |
| Found, join by code, join by link (also in lower case), wrong or malformed code | Passed |
| Blank, invisible, very long, emoji, reserved and look-alike names | Passed |
| Same name, or same new code, at the same moment | Passed |
| Refresh keeps name, class, level, coins and folded list | Passed |
| The same hero in two windows; two heroes in two tabs | Passed |
| Release a name and rejoin from another browser | Passed |
| Joining late in each of the five stages | Passed |
| Blocked browser storage (known: a refresh loses the hero) | Passed |

### Game Master
| Check | Result |
| --- | --- |
| Make GM: asks first, announced, powers move at once, also mid-duel to the opponent | Passed |
| Staff can't be taken while the GM is here; two takers at once, only one gets it | Passed |
| GM leaves, is replaced, returns and is handed the staff back, in each of the five stages | Passed |
| Taking the staff is announced | Fixed (10) |
| GM's connection dies silently | Fixed (3) |
| Ordinary heroes can't move the party, release names, hand on the staff or see who is away | Passed |
| Only the GM can peek at the Chronicle | Passed |

### Stages
| Check | Result |
| --- | --- |
| All five forwards and backwards, one at a time and in jumps, with double clicks | Fixed (2) |
| Each XP bonus paid once however often the party steps back | Passed |
| Bar, ring and arena open and close on time; tankards and duels cleared | Passed |

### Cards, groups, votes and quests
| Check | Result |
| --- | --- |
| Add, edit, burn; only your own; only in the right stages | Passed, one small thing open (5.3) |
| Group by drag and by click, split, name, rename, clear the name | Fixed (1, 7) |
| Coins: limits, taking back, on groups only, order and points | Passed |
| Pledge, accept, owner, remove, tick, untick; who may do so | Fixed (8, 9), open (5.1, 5.2) |

### Anonymity
| Check | Result |
| --- | --- |
| Raw messages in every stage: no author, no voter, no votes before the Adventure | Passed |
| XP, numbers and awards don't hint at authors or voters | Passed |
| Mood stones | Fixed (6) |

### Fighting, dueling and XP
| Check | Result |
| --- | --- |
| Every class strikes; hit points right for score and pack; only the struck monster jolts | Passed |
| Pledging lands a blow; slain monsters stay slain | Passed; a pack led by a slain monster is now fought again (`b1dcb1f`) |
| Duel: ask, accept, decline, expire, busy ring, class locked, knock-out, time, opponent leaves, called off | Passed |
| XP and levels, checked against a separate tally | Passed |

### The world
| Check | Result |
| --- | --- |
| Every place, crop and lamp can be reached from the start; heroes never end up inside anything | Passed |
| Gong, well, notice board, scarecrow, campfire, pond, farm, beer, sips, toast | Passed |
| Trees and rocks: two at once, walking through the gap, kept after a restart | Passed |
| All lamps lit: the surprise reaches everyone | Passed |
| Cultists: by name, card, group name and quest; permanent; can't change class | Passed |

### Chronicle
| Check | Result |
| --- | --- |
| Every group, card, action, owner, tick, mood and award against a separate record | Fixed (9) |
| Copy and download are the same; file name is right | Passed |
| Scrolling, open table and selected text survive others moving about | Passed |
| Special characters shown in two Markdown readers | Open (5.4) |

### Text and hostile input
| Check | Result |
| --- | --- |
| 53 nasty texts (HTML, scripts, right-to-left, stacked accents, no spaces, emoji, Markdown) in every box | Passed: nothing runs, nothing sticks out |
| Broken, oversized, unknown and too many messages | Passed |

### Connections and saving
| Check | Result |
| --- | --- |
| Cut and restored connection, silent network, server restart, sudden kill | Fixed (3) |
| Card sent while offline isn't lost | Passed |
| 70 kinds of damaged save file | Fixed (12) |
| 14 busy heroes reconnecting; 600 ms delay on a computer slowed six times | Passed: memory steady |

### Browsers and screens
| Check | Result |
| --- | --- |
| Chromium, whole game | Passed |
| WebKit (Safari's engine, on Linux), whole game with real mouse drags | Fixed (1) |
| Firefox 162 (on Linux), whole game with real mouse drags | Passed |
| 1366x768, 1920x1080, 3440x1440, high-density, zoomed in | Passed; when zoomed to about 200% boxes overlap but all can be used |
| Tablet, touch | Fixed (11) |
| Phone | Open (5.5) |
| Keyboard only | Fixed (4) |
| Tab in the background | Passed |

## 4. The 15-player retros

Two full retros on the final game code (`ce4b35a`), one with the GM at 1366x768 and one at
1920x1080. Five heroes played in real browsers and ten over plain connections.
Each took about 8 minutes: 30 cards, 20 topics after grouping, 9 quests. Scripts played all
fifteen, at a person's pace; no people took part.

What happened on the way, as in a real team: a mistyped code, a name already taken, a late
joiner, a lost connection while adding a card, a swapped laptop, a card grouped by mistake,
a step back for a forgotten card, a server restart during the Tribute, a duel, the GM
dropping out, someone taking the staff and handing it back, a monster slain by the GM's button, and a quest ticked by mistake.

| | GM at 1366x768 | GM at 1920x1080 |
| --- | --- | --- |
| Checks passed | 112 of 112 | 112 of 112 |
| Clicks that did nothing | 0 of 277 | 0 of 273 |
| Errors in browsers or server | 0 | 0 |
| GM's frames a second while everyone fights (capped at 30, drawn without a graphics card) | 29 | 20 |
| Server memory, at most | 80 MB | 88 MB |

The copied and downloaded Chronicle matched, word for word, a record kept separately of
what everyone entered. At 1366x768 a full board covers part of the banner; the board can
be closed. An earlier run showed the lost-connection notice hidden behind the topic card;
that was fixed (`7f2d7e8`) before these two. Three runs in between showed failures that came
from the test rig (a shared, slower machine; a simulated outage ending just as pages retried),
not from the game; the rig was corrected and both retros run again in full.

## 5. Still open

1. **A half-written quest is lost when the GM changes topic.** The form belongs to the topic that has gone.
2. **Two people accepting the same proposal at the same instant** can add it twice. Either can be removed.
3. **The server lets a GM burn someone else's card in the Gather**, though no button offers it. It takes developer tools.
4. **Markdown export:** a web address containing `*` or `_`, such as `http://x.y/*b*`, gets a stray backslash in some readers. Everything else reads as typed.
5. **Phones in portrait are not really playable.** Boxes cover each other: the party box hides the GM's Chronicle button, the banner lies under the level box, and awards wrap letter by letter. Hints speak of keys, and emotes need a keyboard. Phone controls were never promised, so nothing was built.
6. **Someone watching can still guess.** A hero standing at a place when a card or stone appears there is a clue.

## 6. Suggestions for the owner

None of these were built.

- Show the quest form's text again on the next topic, or warn the GM that someone is still writing.
- The Gather's banner is five lines at 1366x768. It could fold away once a player has added a card.
- The export is dated in UTC, so a retro late in the evening can carry another day's date.

Decided by the owner since, and done:

- Heroes who tie for an award share it (`491253b`).
- Other heroes' cards no longer say "Not yet revealed" (`22e648b`).
- Awards and numbers stand still once the Chronicle opens (`63e2b31`).
- A living monster joining a slain one brings the whole pack back, whichever is dragged (`b1dcb1f`). Monsters slain as a pack all stay slain if split.
- The GM has a **Slay** button, and the buttons for topics and for stages have a labelled row each (`c585401`).
- Phones are not worth building for.

A small flaw seen on the way is also fixed: on a tablet, the Chronicle button stuck out of its box (`ce4b35a`).

## 7. Not tested

- **Real Safari on a Mac, iPhone or iPad.** WebKit on Linux shares its engine but not its input, sound or screen.
- **Edge** separately; it uses the same engine as Chromium. **Firefox and Safari's engine** were played through once each, not put through every check.
- **How it sounds.** The settings work and are remembered; nobody listened.
- **Real people playing for the first time.** Clarity was judged from screenshots and the texts.
- **A real network between places**, and the hosted site itself. Delays and cuts were simulated.
- **A real background tab.** The page was told it was hidden and its drawing stopped; a browser may also slow its timers.
- **Screen readers.** Only keyboard use was checked.

## Scripts

`qa/` holds the scripts, in a commit of their own that need not be merged. Each starts its
own server, for example `node --import tsx qa/net.mjs 4700`.
