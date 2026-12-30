'use strict';
/* ------------------------------------------------------------------
   What Emma notices. Observations feed the thesis desk; books
   each add a passage; examinables get two commentaries, one scholarly
   and one that escapes before she can stop it.
------------------------------------------------------------------- */
const OBS = {
  hand: 'Simone’s hand was in the small of my back from the car as far as the carpet. I could draw you the exact place.',
  stamp: 'The ticket is a pair of lips, stamped in red on the back of the hand. It does not come off. I have tried, though not hard.',
  tester: 'The love-tester measures the damp of the palm and calls it the heart. I looked for the flaw in the method. I came out *volcanique.*',
  sighs: 'Cabinet of Sighs, cylinder 11, 1908: two persons, after a quarrel. One of them laughs. It is the only thing in the hall that nobody posed for.',
  venus: 'The plaster Venus in the hall is cast from a mould with a seam. Someone has filed the seam away, very tenderly, only where a person would look.',
  under: 'At the Booksellers’ Row nobody lies about what they sell. They only lower the voice for it. *Under the counter* is a tone, not a place.',
  counterfeit: 'M. Poulet’s false bindings: a prayer book’s jacket on a novel that has never prayed. The disguise is better sewn than the book.',
  hair: 'Simone re-pinned my hair with four pins. It needed two.',
  contest: 'I have come second in a competition I did not enter for resembling a woman I do not resemble. The crowd did not mind. A crowd wants the pose, not the person.',
  stocks: 'The Iron Rose stocks: oak, pegged, and the wrist-holes are lined with green baize. Somebody has considered the comfort of a person who is supposed to have none.',
  iron: 'The shackle pins lift straight up. You need only to be tall enough, or patient enough, or alone.',
  hum: 'He hums plainchant when he hammers. When the humming stops, he is looking. This is true of more people than Brother Anselm.',
  thread: 'The prop-master’s knots carry a red thread and are tied to be untied. Brother Anselm’s have no thread and are not. *Same rope. Same wrist. Different intention.*',
  anselmhands: 'Brother Anselm apologises to the rope before he pulls it tight. Not to me. To the rope.',
  crowd: 'I said “I am not acting” to four hundred people and they applauded the line reading.',
  simonewatch: 'Simone sat through the entire pageant with her chin on her hand. She did not look worried and she did not look away.',
  faint: 'A swoon is a kind of sentence: subject, verb, floor. The trick is to mean it on the way down.',
  bastien: 'Bastien keeps every rope he has ever retired, labelled, on its own hook. *“They held people,”* he said. *“You don’t throw that out.”*',
  wrists: 'After the pageant Simone held both my wrists, and Lucien put his hand over hers. It was looser than iron and I could not have moved.',
  row: 'The Row has a way of closing a conversation around you, the way you’d shelve a book.',
  spine: 'I have been sewn as a text block: five stations, waxed linen, a black finish. She has kept the tension even all the way down. I have seen royal commissions with less care in them.',
  humcolette: 'Madame Colette hums while she works, always the same waltz, always a bar ahead of her needle.',
  sentence: 'The binders’ knots are a written language. I was tied with five words: WHAT IS TIED WITH CARE DOES NOT COME APART. Unread, a binding is a wall. Read, it has a last word, and you can begin there.',
  mistake: 'Pull the wrong station and every other station tightens. A bound book defends its middle.',
  dictum: 'Colette, on whether a binding holds or cuts: *“Depends who ties it, chérie.”*',
  trade: 'I was to be exchanged for eleven plates and a promise of the Rue Lepic. It is useful to know one’s price. I had assumed less.',
  cutcord: 'She cut one cord “for the sake of the craft”. I have it round my wrist, under the bangle. It weighs nothing. I keep checking.',
  theo: 'The journeyman, Théo, has been two years on the overcast stitch and is not allowed to use black thread. He said this the way other men say they are not allowed to marry.',
  embrace: 'An embrace is supposed to loosen. I timed it by the marquee bulbs. It went round four times and did not.',
  blank: 'I opened the notebook to record what happened under the marquee and I have written nothing. I note that here, for completeness.',
  ada: 'The Baronne Ada says there are two kinds of looking. One wants to be noticed. The other would rather die. “And you, my dear, have been getting the second kind all year, with your back to it.”',
  mirror: 'In the salon mirror I looked up and Simone was already looking. The third time, she did not stop.',
  wine: 'The wine they bring me here is excellent, I’m told. I hold it. It gives my hands an alibi.',
  beam: 'Mireille says a film is twenty-four small captivities a second. It is only the dark in between that lets anything move.',
  vane: 'Dolorès Vane signs her stills with the wrong date on purpose. “So they’ll know which of them was actually there.”',
  reel: 'A reel is missing from the Lantern: one print, no negative. The twins from the Gallery were asking for it. They ask by standing very close and saying nothing.',
  orchideelook: 'Orchidée looks at a person the way one reads the last page first.',
  pondi: 'A dealer’s pattern book from Pondichéry, 1902: borders for saris, a hundred and twelve of them, each with a ship’s name. No. 41 is on my hem.',
  rain: 'Rain on café glass. They are across the street. I can see the marquee through my own reflection and it is saying EXPOSITION over my face.',
  dark: 'Under a hood you count. Fourteen steps down. Two gloves. One door that drags. I counted because it was something of mine they hadn’t thought to take.',
  unsigned: 'The cellar rope: seventeen crossings, no signature. Every binding I have ever studied was made by someone who expected it to be seen.',
  tap: 'Gold on iron carries further than a voice. Grandmother’s bangle crossed the Indian Ocean to be a doorbell.',
  allright: 'Someone asked if I was all right *before* they touched the knot.',
  supper: 'Gustave’s ratatouille comes in circles: red, gold, violet, green. Like a rose window you’re allowed to finish.',
  kneel: 'In public she is the law. In that room she is his. She knelt down as though she were putting something heavy on the floor.',
  confess: 'They made the case against themselves, in turn, in full, with the door open. I have attended worse defended theses.',
  asked: 'It holds completely differently when you ask for it.',
};
const BOOKS = {
  manuel: { t: 'Manuel du relieur', d: 'M. Lenormand, 1827. Five francs. One (1) scholarly book, purchased', p: 'Lenormand advises the apprentice that “the sewing is the book; all else is clothing.” Every clandestine binder interviewed for this study quoted him from memory, and none could say where they had read it.' },
  case1: { t: 'Withdrawn Plates of the 1925 Exposition', d: 'Loose, in a folder marked PLOMBERIE', p: 'The eleven plates suppressed in 1925 were filed by the prefecture under Plumbing, where they were consulted, according to the register, four hundred and six times.' },
  chansons: { t: 'Chansons de salle de garde', d: 'The binding is a Latin grammar', p: 'The false jacket is not mere concealment. It is a joke shared between the binder and the one reader who will open it; that is to say, a confidence.' },
  almanach: { t: 'Almanach des Demoiselles', d: '1889. Pressed violets at March', p: 'Marginalia in at least three hands record not the ladies’ prices but their opinions, chiefly of the weather, the gentlemen, and Monsieur Eiffel.' },
  registre: { t: 'Registre de la Maison, 1911–1946', d: 'A ledger bound in black shagreen', p: 'The ledger lists every object in the house and who was owed for it. Of the women it says only the names of flowers. A binding may also be a way of not writing something down.' },
  projection: { t: 'Conseils au projectionniste', d: 'Carbon arc burns on every page', p: 'The projectionist’s manual of 1931 gives one instruction in capitals: NEVER LEAVE A FILM ALONE IN THE GATE. It will burn at whatever it was showing.' },
  sappho: { t: 'Fragments', d: 'Privately printed for A., 1926; forty copies, thirty-nine burned', p: 'Where the papyrus is torn, the printer of the Salon edition has set not brackets but blank space, a full page at a time. Readers report turning those pages most slowly.' },
  sermons: { t: 'Sermons against Comfort', d: 'Br. A., unfrocked. Self-bound, badly', p: 'Br. A.’s third sermon holds that a man who ties what he loves to a post has made an argument, not an embrace. He appears not to have taken his own notes.' },
  pattern: { t: 'Borders & Their Ships', d: 'Pattern book, Pondichéry, 1902', p: 'Border no. 41, “for the *Dupleix*,” is a key-pattern in gold on green, and hems the dress in which much of this research was conducted. The author’s grandmother carried nine such lengths to France in 1911 and wore them to teach French children long division.' },
  phrase: { t: 'La Phrase cousue', d: 'The syndicate’s own grammar of knots. One copy. Now, apparently, mine', p: 'Thesis Source No. 1. The binders of the Rue —— have for a century and a half maintained a written language of which no word has ever been written. It is here described for the first time, by permission, and under certain conditions.' },
  dissent: { t: 'Reports of the Chamber, 1951', d: 'S. Marchand, dissenting', p: '“The Court is asked whether this book is obscene. The Court has read it twice. I submit that the second reading is the evidence.” — Mme S. Marchand, dissenting.' },
};
const EXAM = {
  tester: { n: 'The love-tester', act: 'Take hold of the handles', s: 'Two handles, six lamps, one sou. *Glaciale, sage, tiède, tendre, ardente, volcanique.* It’s reading the damp of the palm. It is a machine for measuring sweat.', v: '', fn: () => Story.tester() },
  mutoscope: { n: '“The Glove”', act: 'Look through the keyhole', s: 'A mutoscope: eight hundred photographs on a drum. One sou, one keyhole, one crank, and you supply the speed yourself. A lady comes home and takes off a glove. That’s the whole of it.', v: 'I’ve put in four sous. It’s a very long glove.' },
  mutoscope2: { n: '“The Waltz”', act: 'Turn the crank', s: 'Two people in evening dress, dancing, with no music and no company. It ends on the top of his head, as he bends to her neck.', v: 'And then it goes dark and wants another sou. I believe I’ve understood the economy of the entire building.' },
  horn: { n: 'The Cabinet of Sighs', act: 'Listen', s: 'A phonograph, and a rack of wax cylinders. “*Soupirs divers,* 1908.” Every sigh has a number, a name, and a reason.', v: '', fn: () => Story.sighs() },
  marquee: { n: 'The marquee', act: 'Write it down (save)', save: 1 },
  venus: { n: 'Plaster Venus', s: 'After the Medici, by way of a department store. The mould seam has been filed away.', v: 'Only in certain places. Someone was very… thorough. I should note where. I have noted where.', obs: 'venus' },
  venus2: { n: 'Second Venus', s: 'The same cast, reversed. Together they’d have framed a doorway: a pair, always facing each other, never touching.', v: 'That seems a long time to stand like that.' },
  boothA: { n: 'Corsetry', s: 'Whalebone, spring steel, silk coutil. Lacing is structurally identical to a tight-back sewing.', v: 'You’d need a second person to do up the back. I expect that’s the design flaw. I expect that’s not a flaw.' },
  boothB: { n: 'Colonial Curiosities', s: 'Fans, sandalwood, a heap of “Oriental” trimmings. And at the bottom, a real thing: a dealer’s pattern book from Pondichéry.', v: 'He asked where I was from. I said Montrouge. He said no, *from* from. So I read him the ship’s name off page forty-one, and he let me have it for two francs and an apology.', obs: 'pondi', book: 'pattern', find: 'Border No. 41. She holds her own hem against it. It is the same border.' },
  boothC: { n: 'Mechanical Novelties', s: 'Clockwork. Swiss movement, brass case, engraved “For the Weary.” Function unstated.', v: 'I asked what it was for and the man said “for ladies” and the lady said “for Tuesdays.” I’ve written both.' },
  boothD: { n: 'Photographic Studies', s: 'Albumen prints, numbered, for the use of artists. The models look directly at the lens.', v: 'As though the lens were the one with something to be embarrassed about.' },
  benchHall: { n: 'A bench', s: 'Cast iron, Marchand & Cie. He makes even the benches face each other.', v: 'He told me once that a room is only a way of arranging who sits next to whom.' },
  pianoStage: { n: 'The piano', s: 'An Érard. The candle brackets are gone, and the varnish under them is darker.', v: 'Somebody has written *slower* on the sheet music. Then, in another hand, *slower.*' },
  vanity: { n: 'The performers’ screen', s: 'Behind it: powder, spirit gum, forty hairpins, an almanac for 1889 holding up a table leg.', v: 'The violets in it are still violet. How are they still violet?', book: 'almanach', find: 'She swaps the almanac for a folded programme. The table hardly wobbles.' },
  seats: { n: 'The back row', s: 'Double seats, no armrest between. Installed at the rear.', v: 'You can’t see the film nearly as well from here. Oh.' },
  projector: { n: 'The projector', s: 'Carbon arc, two lamphouses, changeover by hand. The beam is full of dust. The dust is most of what you’re looking at.', v: 'It’s like watching somebody’s breath have an idea.', obs: 'beam' },
  filmcans: { n: 'Film cans', s: 'Labelled in Mireille’s hand: THE SULTAN’S TYPIST, reels 1, 2 and 4. A manual jammed under the lid.', v: 'What happens in three?', book: 'projection', find: 'The manual is singed at the corner where every manual here is singed.' },
  stall1: { who: 'seller1', n: 'M. Poulet’s stall', s: 'Theology above, geography below. Behind geography, another sort of geography.', v: 'He says if I have to ask, he has to charge me. I said I was asking for the Sorbonne. He said that’s extra.', obs: 'counterfeit' },
  stall2: { who: 'seller2', n: 'Mme Faustine’s stall', s: 'Curiosa, seventeen-forty to the Occupation. Rebacked, most of them. Read, all of them.', v: 'You can tell which pages. They fall open.', obs: 'under' },
  stall3: { who: 'seller3', n: 'Achille Dorante’s stall', s: 'Very fine, very quiet, no prices. Waxed linen, sewn on raised cords, black endbands.', v: 'I’ve never seen that finish at the tail. It isn’t in Lenormand. It isn’t in anybody.' },
  case1: { n: 'A locked bookcase', s: 'Locked, technically. The hinges are on the outside.', v: 'I was only looking to see if one could. One could.', book: 'case1', find: 'A folder marked PLUMBING. It is not plumbing.' },
  spool: { n: 'A spool of black cord', s: 'Three-ply linen, waxed, dyed in the skein. Too good for the Row; too heavy for sewing.', v: 'It’s very smooth. I’ve wound it round my hand to see how it lies. I’ve unwound it. No one saw.' },
  trunk: { n: 'A trunk of remainders', s: 'Latin grammars, eleven. One of them scans much too well.', v: 'Gaudeamus indeed.', book: 'chansons', find: 'Inside the Latin grammar: sixty-two songs, none of them Latin.' },
  bar: { n: 'The mirrored bar', s: 'Zinc and rosewood, silvered glass to the ceiling. You order from a person and are served by a reflection.', v: 'From here you can see everyone who’s looking at you. I hadn’t thought about there being an *everyone*.' },
  pianoSalon: { n: 'The salon piano', s: 'A half-moon of rings on the lid, one for every glass since 1926.', v: 'The Baronne says each ring is a person. She knows which.' },
  sofa: { n: 'A violet sofa', s: 'Deep-buttoned, sprung low. It is constructionally impossible to sit on this at a distance from somebody.', v: 'I sat on it. I’ve got up again. It was like being agreed with.' },
  sappho: { n: 'Bust of Sappho', s: 'Imaginary, like all of them. There’s a cavity in the plinth.', v: 'Sorry. Sorry, Madame. I’m only borrowing.', book: 'sappho', find: 'Forty copies, thirty-nine burned. This would be the other one.' },
  stocks: { n: 'The stocks', s: 'Oak, pegged tenons, iron hasp. Fifteenth-century pattern, nineteen-fifties varnish. The wrist-holes are lined with baize.', v: 'It looks almost… no, it wouldn’t be *comfortable*. I wonder how one would find out.', obs: 'stocks' },
  pillory: { n: 'The pillory', s: 'Standing height. Adjustable. That isn’t period.', v: 'Adjustable for whom?' },
  forge: { n: 'A working forge', s: 'Leather bellows, charcoal, a rack of tongs. Genuine: the slag is real slag.', v: 'It breathes. You find yourself breathing along with it.' },
  anvil: { n: 'The anvil', s: 'Struck smooth in the middle. There’s a small shackle cooling on it, bracelet size.', v: 'Bracelet size. I held my wrist up to it. For scale.' },
  throne: { n: 'A painted throne', s: 'Lath and gilt, hollow. Someone keeps his sermons in the seat.', v: 'Three hundred pages against comfort. He’s used it as a cushion.', book: 'sermons', find: 'SERMONS AGAINST COMFORT, by Br. A. The stitching is appalling.' },
  chains: { n: 'Chains', s: 'Hand-forged. Long links, light gauge; the noise would be out of proportion to the hold.', v: 'I only wanted to hear it. It *is* out of proportion.' },
  bed: { n: 'A bed, roped off', s: '“Chambre No. 4, c. 1890.” Horsehair, brass, a canopy with a looking-glass set in it.', v: 'So that you could see the… ceiling. No. So that the ceiling could see you.' },
  bed2: { n: 'A second bed', s: '“Chambre No. 9.” The bell-pull is worn. The bolt is on the outside.', v: 'The label says *charming*. The bolt is on the outside.' },
  corset: { n: 'Corset, 1902', s: 'Forty-six centimetres. Eleven bones, one snapped and mended in a different thread.', v: 'Somebody mended it for her. Or she did it herself, with somebody else’s thread. I’d like to know.' },
  masks: { n: 'Masks', s: 'Venetian, leather. The donor’s card says ANON., which is either discretion or wit.', v: '' },
  ledger: { n: 'The house ledger', s: 'Double-entry, very clean. Flowers down the left, francs down the right.', v: 'They’re not flowers.', book: 'registre', find: 'The case isn’t locked. It ought to have been locked. A carbon of the register is folded in the back; she takes that.' },
  keys: { n: 'A tray of keys', s: 'Thirty-one keys, one for each night of a long month. No. 4 is missing.', v: 'The dust says recently.' },
  screenG: { n: 'A lacquer screen', s: 'Black, orchids, mother-of-pearl. There’s a draught from behind it.', v: 'Cold air. Cellar air. It goes *down*, whatever it is.' },
  zinc: { who: 'patronne', n: 'The zinc', s: 'Coffee, five francs. Coffee with a view of the Exposition, seven.', v: 'I took the seven.' },
  stocksB: { n: 'Rehearsal stocks', s: 'The hinge is a single brass screw. It’s stage furniture. The other one, outside, isn’t.', v: '' },
  propRopes: { n: 'The prop rack', s: 'Each rope on its own hook. Each with a red thread run through the lay.', v: 'And one hook empty, and no thread on what’s round my wrists.' },
  press: { n: 'Nipping press', s: 'Cast iron, 1880s, the screw greased this morning.', v: '' }, sewframe: { n: 'Sewing frame', s: 'Five cords strung taut, waiting for a book.', v: '' }, benchBind: { n: 'The bench', s: 'Needles in order of size. Paste. A bone folder worn to the shape of one thumb.', v: '' },
  zinc2: { n: 'Gustave’s counter', s: 'Chipped enamel, a cat, a wireless playing very low.', v: '' },
  sofaAp: { n: 'The long sofa', s: 'He must have designed it for three. It’s an odd length for two.', v: 'I wonder how long they’ve had it.' },
  tea: { n: 'Tea', s: 'Cardamom, ginger, far too much pepper. Someone has tried to make my grandmother’s chai from my description of it.', v: 'It’s *terrible*. It’s exactly as terrible as mine.' },
  studioRopes: { n: 'The cord samples', s: 'Silk, wool, chenille, bullion. Tiebacks for the pavilions, hanks for the theatre. Labelled by what they’re meant to hold.', v: 'There’s a hook with no label and a gold-and-red cord on it. I didn’t ask. I looked at it for quite some time.' },
  studioDesk: { n: 'Lucien’s desk', s: 'Swatches, a scale model of this room. In the model there are three little paper figures.', v: 'One of them is green.' },
  lawbooks: { n: 'Simone’s shelf', s: 'Reports of the Chamber, 1946 to now. One volume falls open.', v: 'You can tell which pages.', book: 'dissent', find: '“Mme S. Marchand, dissenting.” Emma reads it standing up, twice.' },
};
const NOTES = {
  now() {
    const p = G.S.phase, f = G.S.flags; if (f.dayDone) return '*A binding can be a prison, or it can be* — I know how it ends. I know *exactly* how it ends.'; if (f.thesisIn) return 'My thesis is *in.* Six o’clock, on the last stroke, stamped. There’s one line to follow, when I’ve found out what it is. I’m finding out on Saturday.'; const n = UI.pages(), left = `${['No pages', 'One page', 'Two pages', 'Three pages', 'Four pages', 'All five pages'][n]} written${n && n < 5 ? `, ${['', 'four', 'three', 'two', 'one'][n]} to go` : ''}. ` + '*My thesis is due tonight.* Five pages from life, in the night porter’s hands at the Sorbonne, before the six o’clock bell. If they’re not, I don’t graduate.\n\n';
    return left + ['*Plan:* the Exposition de l’Érotisme, adults only, for scholarly reasons. See the shows. Talk to everyone. Buy one (1) scholarly book. Write it down as I go. This is entirely achievable. (I am also here with S. and L. This is not relevant to the thesis. I have underlined *not.*)', '*Plan, revised:* have been chained to a wall, applauded, and carried. The page about it is *good.* Nothing further need happen to me.', '*Plan, revised again:* have been bound as an octavo and set at liberty as a colleague. The Baronne Ada’s salon is said to be safe ground.', '*Somebody else’s handwriting:* page 44, found in the gutter of the Rue de la Reliure. The pencil line runs off the edge.', 'I have been told to eat first. It was put to me as a ruling.', ''][Math.min(5, p)];
  }
};
/* ------------------------------------------------------------------
   The thesis. Each page has gaps; she fills them with what she saw.
   [observation, words for the page, footnote]  — null: always available
------------------------------------------------------------------- */
const THESIS = {
  one: {
    title: 'Page 31 — Of Theatrical Bindings', where: 'Behind the performers’ screen, on somebody’s powder table',
    body: 'It is customary to divide bindings into the *functional* and the *decorative*. The author, having had occasion this evening to examine the question at close quarters, proposes a third class: the *theatrical*, in which the binding is made to be seen, and {0}.\n\nThe principal evidence is {1}. That such devices should persist into the present decade suggests that the public does not come to see a person held. It comes to see {2}.\n\nOne spectator, observed throughout, {3}.',
    slots: [
      { q: 'What makes it theatrical?', o: [['thread', 'is tied, from the first turn, in order to be untied', 'The prop-master’s work is distinguished by a red thread. His colleague’s is not. The distinction was felt before it was seen.'], ['stocks', 'attends, discreetly, to the comfort of its occupant', 'Green baize; see also felt linings in presentation boxes for silver.'], [null, 'is considerably louder than it is strong', 'Long links, light gauge.']] },
      { q: 'Name your evidence', o: [['iron', 'the lifting pin, which releases to anyone tall, patient, or alone', 'The author was, in succession, all three.'], ['anselmhands', 'the habit, in one practitioner, of begging pardon of the rope', 'He did not beg pardon of the author.'], [null, 'the costume, which laces up the back and therefore implies a second person', 'Wardrobe: Mlle Odile, without whom the author would have been cold.']] },
      { q: 'What does the public come for?', o: [['crowd', 'someone say truthfully that she is not acting, and to applaud the line', 'Four hundred persons (organiser’s figure).'], ['faint', 'the moment at which the held thing lets go', 'The author’s own swoon was described in the wings as “definitive.”'], ['contest', 'the pose, and will accept nearly anyone inside it', 'The author placed second. The matter is closed.'], [null, 'the knot', 'Which it cannot, from the stalls, read.']] },
      { q: 'And the spectator?', o: [['simonewatch', 'did not look worried, and did not look away', 'Personal observation, from a height of one metre eighty, in torchlight.'], ['wrists', 'afterwards took both the author’s wrists, as if to check the evidence', 'Her husband’s hand was on top. No conclusion is offered.'], ['hair', 'had earlier used four pins where two would serve', 'The author has counted them. They are still in.'], [null, 'is a member of the judiciary and will not be named', 'She has very steady hands.']] }]
  },
  two: {
    title: 'Page 38 — Of the Binders’ Tongue', where: 'A bench in the Grand Hall, with a rare book for a desk',
    body: 'The clandestine binders of the quarter are supposed by the police to keep no records. This is an error of method. They keep them in thread.\n\nThe knots of the trade constitute {0}. The author is in a position to state that {1}.\n\nIt follows that a bound book is not a closed one. It is a sentence that somebody has taken the trouble to {2}; and when the author put to the greatest living practitioner the question of whether such a binding holds or cuts, she was told {3}.',
    slots: [
      { q: 'What are the knots?', o: [['sentence', 'a written language, with a grammar, a syntax and, at the tail, a full stop in black', 'Decoded from a single text of five words. The text was tied round the author at the time.'], ['theo', 'a guild cipher, of which apprentices are taught the letters and not the alphabet', 'M. Théo ——, two years on the overcast, not yet permitted black.'], [null, 'a code, and a rather beautiful one', 'Two adverbs were struck from this sentence. That one was let stay.']] },
      { q: 'You’re in a position to state…', o: [['spine', 'to be sewn by a master is to feel the tension kept even all the way down', 'Personal communication (tactile).'], ['mistake', 'a pull at the wrong station tightens every other', 'Established twice.'], ['humcolette', 'the sewing is done to a waltz, the needle one bar behind', 'In A minor. The author can now do it with a pencil.'], [null, 'the wax is beeswax, with a little rosin', 'It gets under the nails.']] },
      { q: 'A sentence somebody has troubled to…', o: [['row', 'close round a reader, the way one shelves a book', 'The author was the book.'], ['trade', 'put a price on', 'Eleven plates and the Rue Lepic.'], [null, 'finish', 'See p. 31, on people who leave things unfinished; and on people who are called so.']] },
      { q: 'And what were you told?', o: [['dictum', '“Depends who ties it, *chérie*”', 'C. —— de la C., personal communication. She was cutting the author loose at the time, which should be taken as part of the citation.'], ['cutcord', 'nothing in words; a cord was cut, and given', 'Now in the author’s possession. On the author’s person. On the author’s wrist.'], [null, 'that it was an impertinent question, and twenty minutes of answer', 'The best seminar the author has attended.']] }]
  },
  cafe: {
    title: 'Page 44 — Of the Cord', where: 'Café de la Reliure. Seven francs, with the view',
    body: 'Let us then be plain. A binding can imprison a thing, or it can hold something precious together. Every cord has two ends and is therefore {0}.\n\nConsider what the hand does when it ties. It does not grasp; it goes *round*. It must learn the size of the thing. It must {1}. The reader who has never been the thing gone round may take the author’s word that {2}.\n\nWe have been taught that to be bound is to be made less: a page among pages, unable to turn itself. But there is no reading a loose page for long. It wants its neighbours. It wants {3}. It wants, the author will say it, *holding*; and if it is asked who by, {4}.',
    slots: [
      { q: 'A cord has two ends, and is therefore…', o: [[null, 'a kind of conversation', 'The author has been looking for this sentence since October.'], ['dictum', 'only ever as good as who is at the other one', 'Colette-of-the-Cords; the author thinks of little else.'], ['cutcord', 'an odd thing to be given one of', 'See: wrist.']] },
      { q: 'What must the hand do?', o: [['thread', 'intend, from the first turn, the untying', 'Red thread. Red thread. Red thread.'], ['spine', 'keep an even tension and never once hurry', 'There is a kind of patience one can feel through a sleeve.'], [null, 'pay attention', 'Weil: “the rarest and purest form of generosity.” She was not thinking of rope. The author is.']] },
      { q: 'The author’s word that…', o: [['wrists', 'it is possible to be held by two people at once and to breathe better', 'Four hands, two wrists. Nobody was counting. The author was counting.'], ['embrace', 'some embraces do not loosen, and one does not mention it', 'Four circuits of the bulbs.'], ['mirror', 'being looked at properly has a temperature', 'Salon Sapho, silvered glass, third glance.'], [null, 'it is not at all like being caught', 'The author has now been caught twice and knows the difference.']] },
      { q: 'It wants…', o: [['blank', 'the blank before the chapter starts, and somebody to turn it', 'One full minute, tonight, under the marquee. Nothing was written. It is the best thing in the notebook.'], ['pondi', 'a hem, a border, a ship’s name: to have come from somewhere and be going on', 'No. 41, the *Dupleix*.'], [null, 'a spine', 'The pun is structural.']] },
      { q: 'And if it is asked who by?', o: [['ada', 'it would rather die, and has had its back to the answer all year', 'Bne A., in conversation. She was looking over the author’s shoulder at the time.'], ['rain', 'it looks across the street, in the rain, at a lit door', 'The author has only to cross it.'], [null, 'it goes very quiet, and underlines *both*', 'This footnote has been crossed out and put back.']] }]
  },
  four: {
    title: 'Page 45 — Of What Is Not a Binding', where: 'The back seat of the Marchands’ car, by the dashboard light',
    body: 'A short page.\n\nThere is a way of fastening a person that is not a binding at all, though it uses the same rope. It can be told by {0}.\n\nThe author has nothing scholarly to add, except that {1}, and that when the door opened, {2}.',
    slots: [
      { q: 'How can it be told?', o: [['unsigned', 'the absence of a signature: nobody meant it to be read', 'Seventeen crossings.'], ['dark', 'the hood, which is put on so that the one who ties need not be looked at', 'Fourteen steps.'], [null, 'the cold', 'One’s breath shows.']] },
      { q: 'Except that…', o: [['tap', 'gold on iron carries further than a voice', 'My grandmother’s.'], ['orchideelook', 'the woman who ordered it never once asked my name', 'It is Emma.'], [null, 'I kept counting', 'I got to four thousand and something.']] },
      { q: 'When the door opened…', o: [['allright', 'somebody asked if I was all right *before* they touched the knot', 'That is the whole of the argument. The rest is notes.'], [null, 'it opened quietly, because he had thought about my being frightened of the noise', 'He builds doors.']] }]
  },
  final: {
    title: 'Conclusion', where: 'Her own desk, on Sunday morning. One sitting',
    body: 'We began by asking what holds a forbidden book together. It has been thread; it has been wax, money, silence, the fear of the police and the love of the trade. The author submits that these are details.\n\nA binding *imposed* {0}. A binding *chosen* {1}. The knot may be the same knot. The author has had the opportunity to compare them, crossing by crossing, and there is no difference that could be drawn.\n\nA binding can be a prison, or it can be a promise. The difference is choice; which is to say, {2}.\n\nOf the clandestine trade, then, we conclude that it was never the books that were bound in secret. It was {3}.\n\nThe author’s thanks are due to {4}.',
    slots: [
      { q: 'A binding imposed…', o: [['unsigned', 'is unsigned, and dares not be read', 'Cf. p. 45. I should prefer not to cf. it again.'], ['mistake', 'tightens wherever it is questioned', 'Cf. p. 38.'], [null, 'is a wall', 'With, in the author’s experience, a door in it.']] },
      { q: 'A binding chosen…', o: [['asked', 'holds completely differently', 'On the binding of books in the rue ——. See also: the binding of the author. Personal communication.'], ['cutcord', 'is one you could cut at any time, and don’t', 'The author was given the shears’ opinion on this. See: wrist.'], ['thread', 'has the untying in it from the first turn, like a red thread', 'M. Bastien, props. I shall write and tell him.'], [null, 'is a door', 'With, in the author’s experience, people on the other side of it, and tea.']] },
      { q: 'The difference is choice; which is to say…', o: [['allright', 'that somebody asked', 'Twice; once in a cellar, and once by a tall window, at about three in the morning.'], ['dictum', 'who ties it', '*Chérie.*'], [null, 'consent, for which the trade has no knot, because it is the hand', 'S.M., reading over the author’s shoulder, has asked that the record show she was moved.']] },
      { q: 'It was never the books. It was…', o: [['blank', 'the people who had left a page blank and were waiting to be asked about it', 'The author has filled hers in.'], ['confess', 'the readers, one to another, and gladly', 'Some of them have a very long sofa.'], [null, 'us', 'Defined, for the purposes of this study, as: us.']] },
      { q: 'Thanks are due to…', o: [[null, 'her grandmother, who carried nine lengths of silk over the sea and cut one of them into the dress this was written in', 'It has a small ink stain now. She would say: good.'], ['ada', 'the Baronne Ada, for closing the book at the right page', '“Children.”'], ['supper', 'M. Gustave, who was told twice', 'Compote of pears.'], ['bastien', 'everyone who ever tied her up, in ascending order', 'The order is available on request.']] }]
  },
};
