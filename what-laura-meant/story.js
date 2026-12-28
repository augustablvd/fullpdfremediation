/* WHAT LAURA MEANT: story data. All prose here is original.

   SCRIPT FORMAT, one instruction per line
     * text                     narration
     X said | meant             a line by speaker X (X{mood} sets the face)
     X#id said                  a line whose Meant comes from LINES[id]; it can be written in the diary
     ?X id said [| meant]       a player line. Followed by:
        - said                    the wider, colder line
        + said                    the closed gap
        -> / => / +>              what is answered to wide / sit / close (any instruction may follow)
     [cond] ...                 run only if cond holds (see cond() in engine.js)
     @command args              staging
   L Laura, B Beth, E Emmy, C Charlie, U Bud, M Marjorie, D Dot, P Mrs. Prewitt, K conductor */

const NAMES={L:'Laura',B:'Beth',E:'Emmy',C:'Charlie',U:'Bud',M:'Marjorie',D:'Dot',P:'Mrs. Prewitt',K:'Conductor'};

/* Laura's diary-worthy Meant lines.
   m: what she meant. safe: the guarded wording. fin: what Beth answers if Laura says it at the station. */
const LINES={
 home:{ch:1,m:"I'm frightened, and nobody here knows it.",safe:"Arrived safely. The weather is fine.",
  fin:["I knew. The first night. I heard it through the wall.","I was frightened too. I only had better clothes."]},
 first:{ch:1,m:"I can't stop looking at you.",safe:"Met the president of the student union.",
  fin:["Then look. I'll hold still.","Nobody will ever look at me like this again, and I'm going to let you go."]},
 belong:{ch:1,m:"I want to belong to somebody.",safe:"Signed the pledge card today.",
  fin:["You do. You belong to you. You're ahead of every girl in that house.","I wanted it to be me."]},
 laugh:{ch:2,m:"I laugh when they laugh. I don't know what's funny.",safe:"Everyone was very gay at dinner.",
  fin:["Nothing was. We were all waiting for somebody to say so.","Four years, and you saw it in two weeks."]},
 boys:{ch:2,m:"I have never once wanted a boy to kiss me.",safe:"No boys to report.",
  fin:["I know, darling. It isn't a thing to be cured of.","For me it was never that simple. I wish I could give you a better reason."]},
 stay:{ch:2,m:"Stay. Please don't go yet.",safe:"Beth looked in to say good night.",
  fin:["I heard you that night, you know. You didn't say a word and I heard you.","Ask me again. No. Don't."]},
 careful:{ch:3,m:"When you're in the room I forget to be careful.",safe:"Beth asked me to help the committee.",
  fin:["Be careful in the city. Then find somebody you can forget it with.","Let it be easy for her. Let it be easy, once."]},
 paint:{ch:3,m:"I'd paint every wall in this town to go on standing next to you.",safe:"Painted scenery until eleven.",
  fin:["It rained on Homecoming. All that blue came off in people's hands.","There is still some on my good shoes. I'll never clean them."]},
 lonely:{ch:3,m:"You look loneliest when you're laughing.",safe:"Beth was in high spirits.",
  fin:["You're the only one who ever caught me at it.","I'll be laughing by Sunday. God help me."]},
 knew:{ch:3,m:"When you took my hand I knew what I was.",safe:"Home late. Hands a disgrace.",
  fin:["What you are is brave. I only held the hand.","I knew too. I knew, and I looked for a word that was smaller."]},
 happy:{ch:4,m:"I'm happy. I didn't know it would feel so much like being scared.",safe:"Worked at the library.",
  fin:["So was I. Put that down somewhere. So was I.","It was the only true thing I did in four years."]},
 love:{ch:4,m:"I love you.",safe:"The party was a success.",
  fin:["I love you, Laura. It's the truth, and it isn't enough, and it's my fault that it isn't.","I love you I love you I love you."]},
 street:{ch:4,m:"I hate that he can hold your hand in the street.",safe:"Charlie called for Beth at eight.",
  fin:["So do I. I'm going to let him anyway.","That's the reason. That's the whole ugly reason. The street."]},
 anywhere:{ch:4,m:"I'd go anywhere. You'd only have to say it out loud.",safe:"Went for a drive. Clear night.",
  fin:["I did say it. I meant it for eight whole days.","I wanted to be the girl who meant it."]},
 shame:{ch:4,m:"I keep waiting to be ashamed, and I'm not.",safe:"Slept badly.",
  fin:["Don't start. Whatever they tell you, don't start.","I'm the one who's ashamed. Not of you. Of this. Of tonight."]},
 same:{ch:5,m:"They'd do the same to us, and I'd still choose it.",safe:"Emmy has gone home.",
  fin:["That's the difference between us. That right there.","I counted what I'd lose. You never even counted."]},
 we:{ch:5,m:"You said we. Nobody ever put me in a we before.",safe:"May travel over the holiday.",
  fin:["There'll be another we. You'll be suspicious of it. Go anyway.","I'll hear that word and it'll be you, all my life."]},
 door:{ch:5,m:"I'm afraid you want the door, and I'm only standing in front of it.",safe:"Beth is upset about the vote.",
  fin:["It was both. I swear to you it was both.","She always knew more than I told her."]},
 proud:{ch:6,m:"I told him about us, and I was proud.",safe:"Spoke to Charlie. He was civil.",
  fin:["He said you were ten feet tall.","I have never once been that tall."]},
 always:{ch:6,m:"Part of me has always known you'd stay.",safe:"Trains run on time in winter.",
  fin:["And you came to the station anyway.","And you came anyway. Oh, my girl."]},
 mine:{ch:6,m:"I'm not going because of you. I'm going because of me.",safe:"Leaving school for the present.",
  fin:["Good. Oh, good. Say that one again when it's raining and you haven't any money.","She doesn't need me. I'm so proud I could break a window."]},
 thanks:{ch:6,m:"I loved you, and you showed me who I am. Thank you.",safe:"Must return Beth's gloves.",
  fin:["You're welcome. Oh, Laura. You're so welcome.","You're welcome. Oh, Laura. You're so welcome."]}
};

const DATES={2:'Thursday, September 26, 1957',3:'Saturday, October 12, 1957',4:'Saturday, November 16, 1957',5:'Sunday, December 8, 1957',6:'Friday, December 13, 1957'};
const PLACES={drawer:{n:'The drawer',d:'Under the good stockings.'},mattress:{n:'The mattress',d:'Between the ticking and the springs.'},
 suitcase:{n:'The locked suitcase',d:'The key goes on a ribbon round her neck.'},textbook:{n:'Inside a textbook',d:'Hollowed out behind Principles of Biology, chapter nine.'}};

const CH=[null,
{n:1,t:'Arrival',who:'Laura',when:'September 1957',s:`
@scene porch day
@music laura
@wear L coat
@put L 180 r
@carry L 1
* The bus had gone. There was nothing for it but the walk, and then the steps, and then the door.
@explore porch1
@scene parlor day
@put L 160 r
@carry L 1
@put D 620 l
@put P 1330 l
@walk L 470
D{smile} You're the new girl! You're Laura. I'm Dot, we're rooming together, I took the bad bed.
^ That's the whole of it: what is SAID, in print, and what is MEANT, in her own hand. Only you can read the hand.
D{smile} Was it an awful trip? | Please be nice. The last one cried for a month.
^ When a line is Laura's, she can LET IT SIT, WIDEN the gap, or CLOSE it. Tap one to hear the line first; tap it again to say it. Or hold it down and she says it at once.
?L t_trip It was fine, thank you. | It was nine hours and I counted every one.
- It was perfectly comfortable.
+ It was nine hours. I counted every one.
-> D Oh. Well, good. | A cool one. I'll wear her down.
=> D You're a good sport. | She looks done in, poor thing.
+> D{smile} Nine! I threw up in Peoria. We're going to get along. | Oh thank goodness. A person.
^ They answer only what they hear. What she meant is kept all the same.
P Miss Laura. Freshmen are in by ten, no gentlemen above the landing, and I inspect. | Forty years of girls. They all think they invented it.
?L t_rules Yes, ma'am. | I have never broken a rule in my life. I'm not sure I could find one.
- Yes, ma'am. Of course, ma'am.
+ I've never broken a rule in my life, ma'am.
-> P Quite so. | That one will bear watching. The meek ones do.
=> P Good girl. Supper is at six. | Thin. I'll see she gets seconds.
+> P Then you'll have a very quiet year, my dear. | I said that once.
@explore parlor1
@scene lroom day
@wear L skirt
@put L 300 r
* A narrow room at the end of the hall. Two beds, one window, a drawer that stuck.
@explore lroom1
@pose L sit 520
* She owed them a letter. A letter has two registers like anything else.
?L t_mother Dear Mother, I am settled in and the girls are lovely. | Dear Mother, come and get me.
- Dear Mother, All is in order. The room is adequate.
+ Dear Mother, I don't know how to do this yet.
-> * Mother would read it aloud at supper and say how sensible.
=> * Mother would read it aloud at supper and be pleased.
+> * Mother would read it at the sink, and not read it aloud.
?L home You mustn't worry about me.
- You are not to worry. I have quite enough to do.
+ I'm a little frightened. I expect it passes.
-> * She underlined "quite."
=> * She looked at it a long time and could find nothing wrong with it.
+> * She nearly tore it up. She licked the envelope instead, quickly, before she could.
@music beth
@put B 1180 l
@mood B smile
B{smile} Is this where they've put you? They ought to be ashamed. This was a closet when I was a freshman. | Oh. Look at her sitting there with her gloves on.
@pose L stand
@walk B 760
* Everyone had told her about Beth. President of the student union; ran the campus, people said, from a telephone. Nobody had said she would lean in the doorway like that.
B{smile} I'm Beth. I run things. It's a bad habit. | I'm Beth. I'm so tired of saying it like that.
?L first How do you do. I'm Laura.
- How do you do. I've heard about your committees.
+ I'm sorry. I'm staring. I'm Laura.
-> B I'm sure you have. They're very dull. | Well. That's me told.
=> B How do you do, Laura. | She says it as if it might be the wrong answer.
+> B{smile} Stare all you like. It's the first honest thing anybody's done to me today. | Don't stop.
B There's a bed in this house and we'd like you in it. Pledged, I mean. Proper pin, dreadful songs. I've got the card here. | I had four other girls on the list. I've just forgotten them.
?L belong I'd be honored.
- If you think I would be suitable.
+ I'd like to belong to something. I haven't, before.
-> B Suitable! Darling, nobody's suitable. Sign. | Who taught you to talk like that?
=> B The honor's ours. That's on the back of the card, in Latin. | Somebody ought to take care of that girl.
+> B Well. Now you have. | I've belonged to everything. It isn't what you think.
@sign
* It was the first thing she had put her name to in that town, and her hand hardly shook.
@exit B
@wait 600
`},
{n:2,t:'The House',who:'Laura',when:'Late September',s:`
@scene parlor eve
@music house
@wear L skirt
@put L 200 r
@put D 520 r
@put M 860 l
@put E 1120 l
@put B 1420 l
@wear B green
* By the second week she knew which stair complained, and who was in love, and who only said so.
@explore parlor2
@walk L 900
E{smile} We're doing confessions. Laura! Who's the boy? There's always a boy back home. | Somebody say something true, I'm bored to sobs.
?L boys Oh, nobody special.
- There is someone. He writes every week.
+ There isn't one. There never has been.
-> M How nice. You must show us a letter. | There is no letter. Why would you lie about that?
-> @set lied
=> M That's what they all say. | She went pink. Not that sort of pink.
+> E{smile} Never? Lucky! Bud's all thumbs and I'm mad for him. | Never. Huh. Good for her, saying it.
B{smile} Leave the child alone. I didn't look at a boy until I was twenty. I was busy running the world. | I looked at them. I kept waiting for it to look like something.
* Everyone laughed. It went round the room like a plate of something.
?L laugh You're all terribly funny.
- I ought to be studying.
+ I don't think I understood the joke.
-> M Diligent. | Prig.
=> D{smile} You get used to us. | She laughed a half second late. I used to do that.
+> B{smile} There wasn't one. You're the first to notice. | How did you do that? Who are you?
@fade
@scene parlor night
@put L 300 r
* At nine the house phone rang, and Beth went to answer it, and Laura was on the stairs with nowhere to be.
@put B 1240 r
@wear B green
@put M 940 l
@put D 760 r
@explore eaves2
@fade
@scene lroom night
@music goodnight
@wear L pj
@wear B robe
@put L 960 r lie
@lamp 1
* Dot was home for the weekend. The other bed was made so tightly it looked like a drawing of a bed.
@put B 420 r
B I'm doing the rounds. Mrs. Prewitt's knees. Are you warm enough? | I drew no straws. I offered.
@walk B 790
?L t_warm I'm fine. | I've been listening for your step since ten o'clock.
- Quite warm, thank you.
+ I was listening for you.
-> B Good. I'll be quick then. | Don't send me off yet.
=> B You're not, your hands are ice. Give here. | They fit in one of mine.
+> B{smile} Were you? I walk like a cavalry. | I walked slowly. I wanted to be listened for.
* She turned down the sheet and folded it, and tucked it in at the shoulder, the way it is done for a child or for somebody else entirely.
B{sad} My aunt used to do this. She did it like packing a trunk. | Nobody has done this for me in fifteen years.
?L t_aunt You do it very nicely. | You're shaking a little. Or I am.
- You needn't trouble.
+ One of us is shaking.
-> B It's no trouble. | It's all the trouble in the world.
=> B High praise. I'll have it put on my door. | Don't move. Don't let me move.
+> B{shut} It's a cold house. | It's me. It's me.
B There. Shall I put out the light? | Give me a reason. Any reason. A glass of water.
* It was a very short word. She had it all ready. It sat in her mouth like a coin.
?L stay Good night, Beth.
- Yes. Please shut the door after you.
+ Don't go just yet.
-> B Sleep tight. | Of course. What did you think.
=> B{sad} Good night, Laura. | Say it. I'd have heard you say it.
+> B{smile} One minute, then. I'll tell you the plot of a very bad movie. | One minute. One minute. Oh, be careful.
+> * It was a very bad movie. She stayed for all of it.
@lamp 0
@exit B
@wait 700
* The floor in the hall complained, and stopped. Whoever was standing there stood a while.
@diary 2
`},
{n:3,t:'Beth',who:'Beth',when:'October',s:`
@scene dance night
@music dance
@wear B gown
@wear C suit
@put B 640 r
@put C 740 l
* Friday, the Fall Formal. Beth had chosen the band, the flowers, and the date. She had not especially chosen Charlie, but there he was.
C{smile} Every fellow in the place wants to cut in. | I still can't believe she comes in with me.
?B b_dazzle Then I'll sell tickets. Dollar a waltz, the proceeds to the new gymnasium. | I could do this asleep. I believe I am asleep.
- Let them wait! I'm having the time of my life!
+ I wish one would. I'm tired, Charlie.
-> C{smile} That's my girl. | That's my girl.
=> C{smile} You kill me. | She's looking at the exit sign.
+> C You? You never get tired. | Tired of what? No. Don't ask.
C I've been thinking about June. Rings and so forth. My father knows a man. | Say yes. Say anything. Say you heard me.
?B b_june You and your father's men! Ask me after midterms. | June. It sounds like a door being shut by someone very polite.
- June would be simply divine.
+ When you say June I don't feel anything at all.
-> C{smile} Divine! I'll wire him! | She said divine. She says divine about sandwiches.
=> C That's three midterms you've said that. | I can wait. I'm good at waiting.
+> C{sad} You'll feel it when you see the ring. You're just worn out. | I heard that. I'm going to pretend I didn't.
@explore dance3
@walk C 700
@walk B 620
C{smile} Kiss me, they're all watching. | Kiss me when nobody is, for once.
?B b_kiss You're very handsome, you know. It's practically a public service. | He is kind and he is handsome and it's like kissing my own hand.
- Smile, darling. The yearbook's here.
+ I'm fond of you, Charlie. I wish that were the word.
-> * The flash went off. In the picture they would look like an advertisement for something.
=> C Come outside a minute. | Come back from wherever you are.
+> C{sad} Fond. I've been called worse. | It isn't the word. I know it isn't the word.
* She caught sight of herself in the bandstand mirror, laughing with her head back. She thought: who on earth is that for?
@fade
@scene office day
@music beth
@wear B yellow
@put B 420 r
@put M 1080 l
@put D 1240 l
* Saturday, the union. From this desk one could move four thousand people about by telephone.
@explore office3
* There was a backdrop to be painted for Homecoming. It needed two people. It needed, if one arranged it right, exactly two.
@arrange 3
@fade
@scene work night
@music goodnight
@band house 0.35
@wear L smock
@wear B smock
@put L 720 r
@put B 900 l
* The workroom, eight o'clock. Forty feet of canvas that was supposed to be sky. Downstairs somebody's record hop came up through the floor.
L{smile} I've never painted anything bigger than a valentine. | I've ironed this smock twice.
B{smile} It's only sky. You can't get it wrong, you just keep going until somebody stops you. | I moved nine people to stand in this room. Do you know that? Of course you don't.
[arr.C.game] * No telephone rang. Charlie was ninety miles off, singing on a bus.
[!arr.C.game] * The telephone rang down the hall, eleven times. That would be Charlie, who had not been sent quite far enough.
[!arr.C.game] B Let it ring. | I ought to have put him on that bus.
[arr.M.paint] M I've done the clouds. I make it nine-thirty; I'm to sign the book. You two are staying? | Two brushes. Both dry. For an hour.
[arr.M.paint] @set mbrush
[arr.E.paint] E{smile} My arm's falling off and Bud's downstairs. Be good! Or don't! | They won't even notice I'm gone. Hm. They really won't.
[arr.D.paint] D I'm all thumbs and I've got a theme due. You finish up. | They keep finishing each other's sentences. I'll go. I'll just go.
L#careful You must have a hundred people you could have asked.
?B b_asked I wanted someone who could stay inside the lines. | I asked for you. I wrote your name down first and built the evening round it.
- You were next on the list.
+ I asked for you. I didn't want a hundred people.
-> L{sad} Oh. Of course. | Of course. Stupid.
=> L{smile} There aren't any lines. | Is she teasing? Let her be teasing.
+> L Nobody's ever done that. | Say it again.
L#paint It's getting awfully blue in here.
B{smile} You've got some on your chin. No. Hold still. You're making it worse. | Hold still so I have a reason.
@walk B 800
B So, what do they say about me, down at the freshman end? | Why am I asking her. I never ask anybody.
L#lonely They say you're the happiest girl on campus.
?B b_happy Well, somebody has to be. It's elected. | She knows. She's standing there with a paintbrush and she knows.
- And they're quite right!
+ And what do you say?
-> L Yes. I suppose they must be. | You looked at the window when you said it.
=> L I didn't vote. | I'd have voted for you to sit down.
+> L{sad} I'd say you're tired. | I'd say come here.
* She was going to wipe the paint off with the rag. That was the arrangement. Then the rag was on the floor, and she had Laura's hand, and neither of them was painting.
B{shut} Your hands are always cold. | This isn't friendship. I've had friendship. I know what it weighs.
L#knew Yours aren't.
?B b_hand We should finish the sky. | I want to stay in this minute until they turn off the building.
- It's late. I'll sign you in.
+ I don't want to finish the sky.
-> L{sad} Yes. It's late. | Did I do it wrong?
=> L There's an awful lot of it. | There's an awful lot of it. Don't let go.
+> * They didn't finish the sky. In the pictures of that Homecoming there is a bare place in the upper left corner, about the height of two people standing.
* Down in the hall the record ended, and for a moment you could hear the needle going round, and then somebody turned it over.
@diary 3
`},
{n:4,t:'The Affair',who:'Laura',when:'November',s:`
@scene lroom day
@music tense
@wear L skirt
@wear P house
@put L 330 r
@put D 520 r
@put P 1130 l
* Inspection. Mrs. Prewitt did the drawers first, then the beds, then whatever took her eye. There was nothing to do but stand there with one's hands folded.
P{n} Miss Dorothy, that wastebasket is a disgrace. | Now let me see. What are they up to this year.
@walk P 900
[place.drawer] * She opened the top drawer. She lifted the gloves. She laid her hand flat on the stockings, and Laura heard her own blood.
[place.drawer] D Mrs. Prewitt! I've got a hot plate! Under my bed! It's a hot plate! | I don't know what's in that drawer. I know her face.
[place.drawer] P{hot} Miss Dorothy. | Thank heaven. A hot plate, I know what to do about.
[place.drawer] @set dotCover
[place.mattress] * She took the corner of the mattress in both hands to test the tuck. An inch. Two inches. The springs sang out.
[place.mattress] P My knees will not have it. Hospital corners, Miss Laura, next time. | There's something under there. There's always something under there. I was nineteen.
[place.mattress] @set prewittKnows
[place.suitcase] P This is locked. | Locked. Nobody locks up a petticoat.
[place.suitcase] L It's only my winter things. I've lost the key. | It's on a ribbon. It's on a ribbon round my neck and it's burning a hole.
[place.suitcase] P You'll want them by Thursday, it's to snow. | She put her hand to her collar. Well. Let her have one locked thing.
[place.suitcase] @set prewittKnows
[place.textbook] * She ran a finger down the row of books and tipped one out. Principles of Biology. She opened it at chapter two.
[place.textbook] P The frog. In my day we were not told about the frog. | I'd have liked to be told about the frog.
[place.textbook] * She put it back spine inward. Chapter nine never came up.
P Satisfactory. | They hold their breath as if I couldn't hear that.
@exit P
@walk D 420
[f.dotCover] D You owe me a hot plate. | I won't ask. I want so badly to be told.
[!f.dotCover] D You're white as a sheet. She only bites the first time. | What was that? What did I just watch?
@fade
@scene stacks day
@music love
@wear L skirt
@wear B yellow
@put L 160 r
* Four o'clock, the library. Beth had said the fifth level, among the bound periodicals, where nobody had been since the Armistice.
@explore stacks4
@put B 1580 l
@walk B 1500
B{smile} You're late. I've read a whole volume of The Journal of Soil. | I've read one sentence of it forty times.
?L happy I had to walk around the block twice.
- I had to see about a reference.
+ I'm so happy I had to walk around the block twice.
-> B{smile} Is that what we're calling me? | I like her when she's haughty. I like her when she's anything.
=> B Were you followed, Mata Hari? | I did three times round. I won't tell her.
+> B{shut} Come here. Come here and say that quieter. | Me too. Me too. Me too.
* There is a particular silence between two shelves of books when nobody is reading. The light was on a timer, and ticked, and went out, and neither of them went to turn it on.
B{sad} We've got till the bell. Then I have to go and be charming to the trustees. | Twenty minutes. I've had whole years I'd swap for twenty minutes.
@fade
@scene backstairs night
@band party 0.8
@music love
@wear L party
@wear B gown
@put L 260 r
* The Harvest party. Two dozen couples in the front parlor. On the back stairs there were only the mops, and the fire bucket, and the band coming through the wall as if it were playing underwater.
@explore stairs4
@put B 820 l
@walk B 640
B{smile} I told Charlie I was seeing about ice. | I have been seeing about ice for eleven minutes. I am the president of ice.
?L street Does he mind waiting?
- You ought to go back to him, then.
+ I hate it that he can hold your hand out there.
-> B{sad} Is that what you want? | Don't be cold. I get cold all evening long.
=> B He's very good at it. | I hate that he's good at it.
+> B{sad} It isn't a hand, out there. It's a sort of handle. | She's right. She's right and I'll go back in and do it.
* Through the wall they had started a slow one. Beth put out her arms the way a man does at a dance, half as a joke.
B{smile} May I? It's only the best band in three counties, and we've got the best seat. | Dance with me. In the mop closet. I've never wanted to dance before.
@hug L B
* They danced on a landing four feet square. It was mostly standing still.
?L love It's a good band.
- We'll be missed.
+ I love you.
-> B{shut} Let them miss us. | Don't. Not yet. One more chorus.
=> B{shut} Is it? I wasn't listening. | I heard you. Whatever it was that you didn't say.
+> B{shut} Shh. Say it into my shoulder. | Nobody ever said it like that. Like the time of day. Like it was just so.
+> @set saidLove
@unhug
* Someone laughed on the other side of the door, and the handle turned a quarter of the way, and turned back.
@fade
@scene car night
@music love
@band none
@wear L coat
@wear B coat
@put L 700 l sit
@put B 580 r sit
* It was Bud's car. Emmy had got the key. They drove till the radio gave out, to the bluff where the couples went, and parked a little apart from the couples.
B{smile} Look at us. Necking on the bluff like Americans. | I never came here with Charlie. I told him I had a headache. For two years.
@duck
B{sad} One year more. I could do it. I could be so good at it, and sit in the front pew of my own life. | Take me somewhere. You. Take me.
?L anywhere You'll be a great success.
- You'd hate it, being nobody in particular.
+ We could go. I'd go anywhere, if you said it out loud.
-> B{sad} Would I? | Would I? I think I'd sleep like a stone.
=> B I always am. | That's not what she wanted to say. I can see it on her like weather.
+> B Don't. I might. | Chicago. New York. A room with a hot plate and her shoes by the door.
[lau.9] B{shut} When you're quiet I can hear you thinking. It's better than the radio. | You've never told me less than the truth, have you. Even when you say it's cold out.
[!lau.9] B What goes on in there? You look at me as if I were a train you'd missed. | You've put it all away somewhere. Tell me where.
@fade
@scene broom night
@music goodnight
@wear L pj
@wear B pj
@put L 760 r
@put B 900 l
@lamp 1
* Emmy was out till God knew when. There was one lamp, with a scarf over it.
* What happened then is not in any of the books that were sold to explain it. It was mostly tenderness, and some laughing, and the astonishment of not having to translate.
@lamp 0
@fade
* A little past three.
B{shut} You have to go, before the milkman. Prewitt walks the hall when her hip's bad. | Stay. Let them find us. No. Go. Go on.
L It's only a hallway. | It's ninety feet and I know every board.
^ Get back to your own bed. HIDE in the dark places (Interact). If the light finds you, you go on, but whoever saw you will remember it.
@stealth
@scene lroom night
@wear L pj
@put L 960 r lie
@put D 1395 l lie
@music goodnight
* She lay on her back with her heart going like a sewing machine. The ceiling was just where she had left it.
?L shame Now I lay me down to sleep.
- Nothing happened. Nothing happened. Nothing happened.
+ I'm not sorry. I'm not one bit sorry.
-> * She said it until it was only sounds.
=> * It was the wrong prayer, but it was the one she knew.
+> * She said it to the ceiling, in a whisper, and the ceiling took it very well.
@diary 4
`},
{n:5,t:'Emmy',who:'Beth',when:'December',s:`
@scene masque night
@music none
@band party 1
@wear B masque
@wear L pierrot
@wear E showgirl
@wear U pirate
@wear M queen
@wear P house
@wear D cat
@put B 300 r
@put E 1000 r
@put U 1090 l
@put L 520 r
@put M 1420 l
@put P 1720 l
@put D 760 r
* The Winter Masque. Everyone had come as somebody else, which was a great relief to everyone.
E{smile} Beth! Beth, look, I'm the Ziegfeld Follies! All of them! | One more glass and I'll be somebody. Two and I'll be happy.
U{smile} Isn't she the end? | I'm going to marry this girl if she'll stand still.
?B b_emmy You're a vision. Give me the glass. | She's going to go through the ice, and I can hear it cracking from here.
- You're making a spectacle of yourself.
+ Emmy, you're drunk, and I'm frightened for you.
-> E{hot} That's the idea, Madam President. | She used to laugh with me.
=> E{smile} Come and get it! | Catch me. Somebody. It's a game. Catch me.
+> E Frightened! You're not frightened of anything. | Don't be frightened. If you're frightened, I'll have to be.
@explore masque5
* She had run this campus for a year from a telephone. She could surely run one parlor for one hour.
@arrange 5
@failbeats
@music none
@band party 1
* It was nobody's idea. Someone shouted for a pirate to carry off his prize, and the band struck up something with a drum in it.
@put U 960 r
@put E 960 l hoist
U{smile} Avast! Mine, by gosh! | Look at her laugh. Look at her!
E{smile} Put me down, you big ape! | Don't ever put me down.
@walk B 760
* Beth was four steps away. She counted them afterward. A strap is a very small piece of ribbon.
@crowd
* The whole top of the costume went. Emmy didn't know yet. She was still laughing. Beth saw it only in the faces, forty of them, going still from the front of the room to the back.
@band stop
* And the band, which had its back to the room, played on for two more bars.
P{hot} Cover that girl. Cover her this instant. | Oh, child. Oh, you poor silly child.
@crowdoff
@pose E stand
@pose U stand
@wear E coat
B Take my cape. Emmy. Look at me, not at them. Look at me. | One beat. I was one beat behind every single thing tonight.
E{sad} It was only a joke. | Why is it so quiet?
@fade
@scene backstairs night
@band party 0.35
@music tense
@wear B masque
@wear M queen
@put B 260 r
@put M 520 r
* It might have been lived down. Beth had the speech half written. But at midnight Emmy was not in her bed, and Marjorie was on the back stairs with a flashlight.
M She's in the pantry, with him. I've sent for Mrs. Prewitt. | I don't enjoy this. I want it noted that I don't enjoy this.
?B b_marj Marjorie, you could go back up to bed. You could have seen nothing. | Please. I have never asked any of you for one real thing.
- I'll have you off every committee on this campus.
+ I'm begging you. It's Emmy. It's only Emmy, and she loves him.
-> M{hot} Is that how you do it? I always wondered. | She frightens me. I'm going to do it anyway.
=> M It's in the bylaws, Beth. You wrote them. | I want her to be angry. She only sounds tired.
+> M{sad} It isn't only Emmy, though, is it. | There. I've said it. God, why did I say it?
[seen.M] M I see a good deal, in that hall, at night. I've only ever reported the one thing. | I saw your little freshman in the dark. I haven't told a soul. I don't know why I haven't.
[f.mbrush&!seen.M] M I notice things. Two dry brushes, for instance. I didn't put that in the book. | Ask me why I didn't. Nobody ever asks me why.
@put P 900 l
P It will have to go to a vote. I'm sorry, Miss Beth. I was hoping somebody would be asleep. | I was hoping it would be me.
@fade
@scene parlor day
@music tense
@band none
@wear B green
@wear M skirt
@wear D skirt
@wear L skirt
@put M 1100 l
@put P 1320 l
@put D 620 r
@put L 500 r
@put B 820 r
* Sunday. White balls and black balls in a cigar box, as it had been done since 1904.
M Conduct unbecoming. All those in favor. | My hand's up. Whose hand is that? It's mine.
?B b_vote I'd like it in the minutes that I vote no. | I built this. I picked the curtains. I'd like to set fire to the curtains.
- The chair votes no. Next item.
+ There isn't a girl here who hasn't done it. She got caught. That's the whole crime.
-> P So noted. | She's gone cold. That's how I went.
=> D I'd like it in the minutes too. | I'm so scared my knees are knocking. No. No. No.
+> * Nobody looked at anybody. You could hear the radiator, and nineteen girls not saying anything.
* It carried, seventeen to three.
@exit M
@exit P
@put E 1250 l
@wear E coat
@carry E 1
E{smile} Well! I've been thrown out of better places. | I haven't. This was the best place I ever was.
B{sad} I had it all arranged. | I moved everybody but you.
E Oh, honey. You can't arrange people. You just get to stand next to them. | Don't cry, or I'll go to pieces on this rug.
[seen.E] E{smile} You look after that one. She's a rotten sneak. I never saw a worse tiptoe in my life. | I came in that window and there she was, lit up like Christmas. I was so glad for you.
[!seen.E] E{smile} You look after that one. I'm not so drunk I'm blind. | You had a scarf on the lamp. Beth. You hate scarves.
@exit E
@fade
@scene lroom day
@music tense
@put M 820 r
@put D 1250 l
@put B 330 r
@wear M skirt
@wear D skirt
* Marjorie, having got the taste for it, was going through the rooms. By the time Beth reached the door there was nothing to be arranged. It was already wherever it was.
[last.drawer] * She had the drawer out on the bed. Gloves; stockings; a small green book with a strap.
[last.drawer] D That's mine. | It isn't mine. It's got her name on it. Look at me, Marjorie, not at the book.
[last.drawer] M Then you'll want it back. | I read one line. I'm not going to say which. Take it. Take it away from me.
[last.drawer] @set dotCover
[last.mattress] * She had the mattress half off its springs, and was looking at something, and then she let the mattress down again, very gently, as if someone were asleep in it.
[last.mattress] M Nothing here. | It says I on every line. I can't. I had a book like that.
[last.mattress] @set marjCover
[last.suitcase] M There's a case that's locked. I could have Mrs. Prewitt cut it. | Tell me not to. Somebody tell me not to.
[last.suitcase] P You could, dear. And then I'd have to look, and then you'd have to. Put it down. | I have been waiting forty years to say that to someone.
[last.textbook] * She held Principles of Biology by its covers and shook it. A pressed leaf came out. Something heavier shifted, and did not.
[last.textbook] M She presses leaves. | She presses leaves. What am I doing in here?
@exit M
@put L 200 r
L I heard the door. | Is it gone? Is it read? Look at her. Look at her face.
@exit D
@walk B 420
B It's all right. It's nothing. It's a house full of nothing. | I'm so tired of being good at this.
L#same Poor Emmy.
B They sang to her, Laura. When she pledged. We all stood in a ring and sang to her. | I led the singing.
L#door What will you do?
?B b_leave I thought I might not stay for the spring. I thought we might not. | I'll go with her. I'll get on a train like a person in a song. I mean it. Tonight I mean it.
- I need some air, that's all. I need to get out of here.
+ I'm leaving, and I want you with me. I love you. Come to New York.
-> L I'd come with you. For the air. | She didn't say me. She said out.
=> L#we We?
+> L#we Say that again. The first word.
B Friday. There's a night train. I'll square things with Charlie, and I'll meet you there. | Friday. Five days. Please let me still be this person on Friday.
@set promised
@diary 5
`},
{n:6,t:'Charlie',who:'Charlie, then Laura',when:'Friday the thirteenth',s:`
@scene porch eve
@music charlie
@wear C coat
@wear L coat
@put C 500 r
@put L 1040 l
* She had told him on the telephone that it wasn't another man. She'd sounded almost sorry about it. It took him until Friday to think of the freshman.
@walk C 860
C I'd like to know what you've been telling Beth. | I drove around for two hours. I've got nothing. I've got a hat.
L I haven't told her anything she didn't know. | My knees are gone but my voice is here. Listen to it!
?C c_what She's not herself. She's thrown over the whole year. She's thrown over me. | Tell me it's the grades. Tell me it's Emmy.
- Freshmen get crushes. She's too kind to tell you so.
+ I love her and I think I've lost her. I want to know who to.
-> L{hot} She's kind to you. Ask her about it sometime. | You can't make me small. Not today.
=> L{smile} She is herself. You never met her. | Oh, that was good. Oh, I didn't know I had that in me.
+> L{sad} You did ask. Nobody ever asks. | He means it. I wish he didn't mean it.
L#proud She loves me. We love each other. We're leaving on the train tonight, and I'm not ashamed, so you needn't be for me.
* She stood there on the step in her good gloves with her chin up. He thought, stupidly, that she looked like someone who had won a race. He thought he had never seen anybody look so happy about something that could finish them.
?C c_lau I see. | I believe her. God help me, that's what it looks like. I never saw it on Beth when she looked at me.
- You'll grow out of it. She will too.
+ I believe you. I wish to hell I didn't.
-> L No. I grew into it. | Poor man. He has to say that.
=> L I'm sorry about June. | I am. I didn't expect to be.
+> L Thank you. | Nobody's ever believed me before. It would be him.
[seen.D] D{sad} Charlie. Go easy. She's a good kid. | I saw her come in that night, on tiptoe, shining. I never said. I'm saying it now the only way I can.
@fade
@scene car night
@music charlie
@wear B coat
@wear C coat
@put C 700 l sit
@put B 580 r sit
* He was meant to be driving her to the station. He had got as far as the grain elevator, and pulled over.
C{hot} It's childish, Beth. It's a schoolgirl thing. You're twenty-one years old. | I'm losing to a girl with a cardboard suitcase and I'm calling *her* the child.
B It isn't childish. It's the only grown thing I've done. | I rehearsed that. It's true, and I rehearsed it.
?C c_child And in ten years? Where do the two of you spend Christmas? | I don't want to be right about this. I just want you to turn round.
- You'll be a scandal by spring and a joke by summer.
+ I'm not trying to scare you. I'm scared.
-> B{hot} Then I'll be a joke. | A joke. Mother's bridge club. A joke, with a nice speaking voice.
=> B{sad} I don't know. | I don't know. I lay awake on that one. I don't know.
+> B{sad} So am I. Don't tell her. | So am I. He's the only one I've told. Why is he the one I tell?
C Do you love me at all? | Don't answer that.
B{sad} I'm fond of you. I love her, Charlie. Only her. I never loved anyone else. | That's the truth. And I looked at the clock when I said it.
@wait 500
* So there it was. He put the car in gear, since somebody had to, and took her the rest of the way.
@fade
@scene lot night
@music charlie
@put C 420 r
@put B 620 l
@carry B 1
* The station had one lamp lit, and a big clock you could read from the road.
C I'll be out here. Half an hour. Then I'll go home, and I won't telephone. | Half an hour. I'd do a year. Don't tell her that.
B Don't wait. I'm getting on that train. | Wait. Please wait. Oh God, what kind of a person am I? Wait.
?C c_wait In case, that's all. | I saw her look at the clock. I'm going to stand here and hope for something lousy.
- Suit yourself.
+ I hope you come back, and I hate hoping it. It's a rotten thing to do to that kid.
-> B You always were a gentleman. | Be a brute. It'd be so much easier.
=> B{sad} In case. | In case.
+> B{shut} I know it is. | I know it is. I've known since the elevator.
@walk B 1000
@exit B
* He turned up his collar and looked at the clock.
@fade
@card2 Three hours earlier|Laura
@scene lroom eve
@music laura
@wear L skirt
@put L 330 r
* It is surprising how little of a room is yours. She had come with one case and she was leaving with one case.
@explore pack6
[seen.D] D I won't say anything. I haven't yet. | I saw you come in, that night in November. I pretended to snore. It's the best thing I ever did.
@pose L sit 520
?L always She'll be there by ten.
- There's no reason in the world she shouldn't be.
+ I know something. I won't look at it.
-> * It was a very firm voice. It would have convinced anyone who wasn't there.
=> * She said it to the lamp.
+> * She didn't look at it. But she moved over and let it sit down.
?L mine I have my ticket. One way.
- One mustn't be dramatic about a ticket.
+ I bought it with my own money. I'd have bought it anyway.
-> * She put it in her glove, and took it out, and looked at it, and put it back.
=> * It had a hole punched in it already, shaped like a little bell.
+> * It was true. She had not known that it was true until it was out in the room.
L#thanks There's one more thing I ought to say to her.
@pose L stand
@diary 6
@pack
@wait 300
`},
{n:7,t:'The Station',who:'Laura',when:'The same night',s:`
@scene station night
@music station
@band radio 0.3
@wear L coat
@wear B coat
@put L 200 r
@carry L 1
* The waiting room smelled of coal and oranges. Somebody's radio was playing dance music behind the ticket window.
@explore station7
@finale
`}];

/* ---------- places to walk about ---------- */
const EXPLORE={
porch1:{goal:'Go up to the house.',spots:[
 {x:420,l:'Read the sign',s:`* LAMBDA HOUSE. Someone had polished the brass and missed the L.`},
 {x:760,l:'Listen at the window',s:`* A piano, badly; somebody laughing. It sounded like a house where everyone had already met.\nL It's a very pretty house. | I could still go home. I could say I was ill.`},
 {x:1200,l:'Ring the bell',exit:1}]},
parlor1:{goal:'Find the stairs and your room.',spots:[
 {x:330,l:'The hall telephone',s:`* A list of names in pencil beside it. BETH, BETH, BETH, urgent, BETH.`},
 {x:760,l:'The composite photograph',s:`* Forty girls in ovals. One of them was looking not at the camera but slightly past it, amused, as if at a friend.`},
 {x:1180,l:'The piano',s:`* The music on the stand was "Heart and Soul," top half only. The bottom half was presumably somebody else's.`},
 {x:1640,l:'Go upstairs',exit:1}]},
lroom1:{goal:'Unpack. Then write home.',spots:[
 {x:520,l:'Write home',exit:1,need:['drawer'],no:`* Unpack first. Mother would ask.`},
 {x:1010,id:'bed',l:'Your bed',s:`* It sagged to the left, toward the window. Somebody had slept here for years facing out.`},
 {x:720,id:'drawer',l:'Unpack',s:`* Two skirts, four blouses, the good stockings. It took no time at all. The drawer stuck, and then it gave all at once. A good drawer for something you didn't want found by accident.`},
 {x:1400,l:"Dot's bed",s:`* A stuffed dog, a hot-water bottle, and a movie magazine folded open to a man's teeth.`}]},
parlor2:{goal:'Join the girls.',spots:[
 {x:520,l:'Dot',s:`D{smile} Sit by me if they get to be too much. I've got fudge. | I'd like one friend here who isn't performing.`},
 {x:330,l:'The telephone list',s:`* CHARLIE for BETH, 4:10. CHARLIE for BETH, 5:25. CHARLIE, no message.`},
 {x:800,l:'The circle by the fire',exit:1}]},
eaves2:{goal:'Someone is talking. Find a place to listen.',spots:[
 {x:560,id:'cur',l:'Hide behind the curtain',hide:1,need:0,s:`M She follows Beth about like a spaniel. Haven't you noticed? | I noticed because I used to.\nD She's homesick, that's all it is. | It isn't. I like her. I'm going to keep saying it is.\nM It's a bit much, is all I say. | It's a bit much. It's always been a bit much. I got over it.`},
 {x:1080,id:'phone',l:'Hide by the hall clock',hide:1,s:`B{smile} Charlie, darling, I'd adore to, I'm simply buried. | I'm holding the receiver an inch from my ear.\nB{smile} No, nothing's the matter! What would be the matter? | What would be the matter. What a good question.\nB I'm looking in on the freshmen tonight. Somebody ought to. | I've already brushed my hair.`},
 {x:1640,l:'Go up to bed',exit:1,need:['cur','phone'],no:`* Not yet. There were voices, and she wanted very much to know what they were saying.`}]},
dance3:{goal:'Do your duty by the room. Then go back to Charlie.',who:'B',spots:[
 {x:260,id:'d',l:'Dean of Women',know:'Knows about the gin. Prefers the gymnasium.',s:`* The Dean pressed her hand and said she was an ornament. Beth said the Dean was too kind. It took four seconds. She had once timed it.\nB{smile} What a heavenly corsage! | I've been charming for nine hours. I'd like to lie face down on a rug.`},
 {x:1050,id:'e',l:'Emmy and Bud',know:'Half in love, half in trouble. No one is watching her but me.',put:['E',1080,'l','party','U',1150,'l','letter'],s:`E{smile} Isn't it swell? Isn't he swell? Isn't everything? | Look how happy I am. Look at me. Look.\nB{smile} Swell. Mind the stairs. | I'd give my right arm to want anything that much.`},
 {x:1500,id:'w',l:'The wall by the coats',know:'She came. She said she wouldn\'t.',put:['L',1520,'l','party'],s:`L I was just getting my coat. | You're in green. I came to see what color you'd be in.\nB You've only just come. | I looked for you at every dance. I thought I was counting the house.\nL Have a nice evening. You look, it's a lovely dance. | You look like the cover of something.`},
 {x:720,l:'Back to Charlie',exit:1,need:['d','e','w'],no:`* Not yet. The president makes a full circle of the room.`}]},
office3:{goal:'Learn who knows what. Then see to the calendar.',who:'B',spots:[
 {x:1080,id:'m',l:'Marjorie',know:'Suspects. Hasn\'t decided what. Tidy minds are the dangerous ones.',s:`M I've drawn up the sign-out sheets. I notice Laura never signs for anywhere. | I notice Laura. I notice you noticing.\nB{smile} She's a mouse. She goes to the library. | Get her out of this building by six.`},
 {x:1240,id:'d',l:'Dot',know:'Protecting Laura. Doesn\'t know from what.',s:`D She doesn't sleep much, Laura. She's all right, though. If anyone asks. | If anyone asks I'll lie. I'm a terrible liar. Please don't let them ask.\nB You're a good egg, Dot. | You're the best of us, and I've never once put you on a committee.`},
 {x:760,id:'t',l:'The telephone',know:'Charlie, twice before lunch.',s:`* Charlie had two tickets to the away game. He would go with the fellows if she was busy. Was she busy? She looked at the calendar and saw that she could be.`},
 {x:460,l:'The social calendar',exit:1,need:['m','d','t'],no:`* First find out who knows what. One never moves a piece without looking at the board.`}]},
stacks4:{goal:'Find Beth, on the far side.',spots:[
 {x:520,l:'A gap in the shelf',s:`* You could see right through, two rows over: a shoulder in a yellow sweater, not turning a page.`},
 {x:860,id:'h',l:'Hide in the bay',hide:1,put:['M',1180,'l','skirt'],s:`@walk M 980\nM I could have sworn. | I could have sworn that was her step. Both their steps.\n@walk M 200\n@exit M\n* She went by with her arms full of periodicals. She didn't look in. She slowed down, and she didn't look in.`},
 {x:1420,l:'The last row',exit:1,need:['h'],no:`* Footsteps, coming this way, with a purpose. Better get out of sight first.`}]},
stairs4:{goal:'Wait for her.',spots:[
 {x:420,l:'Listen at the wall',s:`* Trombones, a long way down. A hundred feet going round and round. All of it for somebody else, and all of it paid for with her dues.`},
 {x:900,id:'h',l:'Hide under the stairs',hide:1,put:['U',1120,'l','suit','E',1190,'l','party'],s:`E{smile} Shh! Shh. You're standing on my dress. | This is the only part of the party I like.\nU We could just get married, you know. | We could. We could just.\nE And miss Homecoming? | Ask me again. Ask me when I'm not laughing.\n@exit E\n@exit U`},
 {x:640,l:'Wait on the landing',exit:1,need:['h'],no:`* Somebody was giggling behind the pantry door. Out of sight, first.`}]},
masque5:{goal:'See who is watching Emmy.',who:'B',spots:[
 {x:520,id:'l',l:'Laura',know:'Mine. No one must see that I think so.',s:`L You're very grand. Who are you? | You're you. I'd know you in a sack.\nB{smile} Catherine the Great. I'm told she was a wonderful organizer. | Come away with me. Come and stand in the mop closet.\n[seen.P] L Mrs. Prewitt keeps bringing me cookies. She says I need feeding, at night. | She saw me in the hall. She's never said so. She brings me cookies.`},
 {x:760,id:'d',l:'Dot',know:'Will do anything I ask, half a minute late.',s:`D Emmy's had four. I counted. I poured two of them into the fern. | The fern looks terrible.\nB{smile} Bless you. And the fern. | Four. And it's not ten o'clock.`},
 {x:1420,id:'m',l:'Marjorie',know:'Watching Emmy. Has been since eight. Has a notebook.',s:`M I hope she has something on under that. | I hope somebody stops her. I hope it isn't me.\nB{smile} It's a costume, Marjorie. So is yours. | Off with your head.\n[seen.M] M I'm not the only one who walks about at night, you know. | Your freshman. In her bare feet. I've known for three weeks.`},
 {x:1720,id:'p',l:'Mrs. Prewitt',know:'Wants not to see it. Will have to, if it happens in front of her.',s:`P I shall retire at eleven, Miss Beth, provided there is nothing to keep me. | Give me nothing to keep me. I beg of you.`},
 {x:320,l:'Take charge',exit:1,need:['l','d','m','p'],no:`* Look at the board first. All of it.`}]},
pack6:{goal:'Pack.',spots:[
 {x:720,id:'a',l:'Empty the drawer',s:`* Stockings, gloves. A blue paint rag that nobody but her would have known was anything.`},
 {x:1010,id:'b',l:'Make the bed',s:`* She made it. Hospital corners. She was damned if she'd leave it any other way.`},
 {x:1400,id:'c',l:'Say good-bye to Dot',put:['D',1330,'l','skirt'],s:`D You'll write? | I know where you're going. I looked up the timetable so I could picture it.\nL I'll write. | You were kind to me every single day and I never told you one true thing.\n[f.dotCover] D You still owe me a hot plate. | I'd do it again. I'd do it with a real fire.\n[f.lied] D And say hello to that boy. The one who writes. | I know there isn't one. I've known since September.`},
 {x:520,l:'Sit down a minute',exit:1,need:['a','b','c'],no:`* There was still the packing.`}]},
station7:{goal:'Wait.',spots:[
 {x:330,l:'The ticket window',s:`K Track two. She'll load when she loads. | Another one with her good gloves on. They never look at the fare.`},
 {x:900,l:'The clock',s:`* It was a serious clock. You could hear each minute arrive.`},
 {x:1480,l:'The window on the road',s:`* Headlights had turned in under the lamp, and gone out. Nobody seemed to be getting out to meet a train.`},
 {x:1120,l:'Sit on the bench',exit:1}]}
};

/* ---------- Beth's ARRANGE boards ---------- */
const ARRANGE={
3:{title:'Saturday the twelfth',lead:'Put everyone somewhere. Leave one room with two people in it.',must:['L','paint'],mustNo:'Laura has to be at the backdrop. That is what the evening is for.',
 who:{C:'Will telephone if he is anywhere near a telephone.',M:'Suspects. Wants a reason to be useful.',D:'Would cover for Laura, and blush doing it.',E:'Won\'t stay where she is put.',P:'Likes bridge. Likes winning at bridge.',L:'The point.'},
 at:{game:['Away game','Bus leaves at noon, back at midnight.'],bridge:['Bridge at the Dean\'s','Home by ten. Nobody escapes early.'],movie:['Pictures, downtown','Double feature.'],house:['Quiet night at the house','Next to the telephone and the sign-out book.'],paint:['Homecoming backdrop, union workroom','You, and whoever you put here.']},go:'Pin it up'},
5:{title:'The next half hour',lead:'Keep everyone who matters away from Emmy until she is safely upstairs.',
 who:{P:'Has to act on what she sees. So she mustn\'t see.',M:'Has a notebook. Would rather not use it.',U:'Adores her. Is the problem.',D:'Will sit on Emmy, if asked.'},
 at:{kitchen:['The kitchen','Something about the punch.'],judge:['Judging the costumes','On the landing, with a clipboard.'],porch:['The front porch','Air. Snow. Quiet.'],emmy:['Beside Emmy','Keeping her still.']},go:'Give the word'}
};
/* Beth's plans at the Masque. Every one of them fails by one beat. */
const FAIL={
P:{kitchen:"Mrs. Prewitt went to see about the punch. There was nothing wrong with the punch. She was back in the doorway one beat too soon.",judge:"Mrs. Prewitt took the clipboard up to the landing, from which, it turned out, one could see everything.",porch:"Mrs. Prewitt stepped out for the air, found it was eleven degrees, and stepped back in.",emmy:"Mrs. Prewitt sat down beside Emmy, who jumped up at once to show her a high kick."},
M:{kitchen:"Marjorie counted the spoons. All present. She came back to say so.",judge:"Marjorie judged the costumes with great fairness, and came down to award Emmy the ribbon.",porch:"Marjorie went to the porch, and saw the dance through the window as plain as a movie.",emmy:"Marjorie went and stood by Emmy with her notebook, and Emmy, who could not bear to be stood by, ran."},
U:{kitchen:"Bud went for ice. He came back with ice, and with half the football team.",judge:"Bud gave every costume first prize, and shouted for the winner to be carried round the room.",porch:"Bud cooled off on the porch for three whole minutes, and came back in with a rush, wanting his girl.",emmy:"Bud was told to keep her still. He picked her up. It was, he thought, the surest way."},
D:{kitchen:"Dot had gone to make coffee. It was perking. It wanted one more minute.",judge:"Dot was at the top of the stairs with a clipboard. She saw it start. She was already running.",porch:"Dot was holding the front door for a cab that was just then turning in at the drive.",emmy:"Dot had Emmy by the wrist. She let go to push up her glasses."}
};

/* ---------- the station ----------
   After each beat, Laura may say any line she wrote honestly. m is what she feels if she can't. */
const FINALE=[
 {s:`B{sad} I haven't got a bag, Laura. I left it in the car. | Look at my hands. Look at them, so I don't have to say it.\nB{sad} I'm not coming. I'm going back to Charlie. | There. There. Now the roof can come down.`,m:"I knew. I knew when I saw your hands."},
 {s:`[beth.5] B I meant every word of it, on Sunday. I want you to know that I wasn't lying. | I told myself the truth all autumn, and here I am anyway. It turns out that isn't the same as being brave.\n[!beth.5] B I got carried away. That's all. I'm awfully good at getting carried away. | That's a lie. I've been lying to myself since October and I'm still doing it, in a train station, to you.`,m:"Don't you make it smaller than it was."},
 {s:`B I got as far as the door of the car, and I thought about Christmas. Isn't that stupid? I thought about who'd send us cards. | I thought about being nobody. I found out how much I mind.`,m:"I'd have made the cards myself."},
 {s:`[spk.c_wait] B He told me it was a rotten thing to hope for. He's out there hoping it. | He's kinder than I am. You're both kinder than I am.\n[!spk.c_wait] B He's a good man. I'll be good to him. | I'll be good to him. I'll be so good he'll never find out what it costs.`,m:"Who is going to be good to you?"},
 {s:`B{sad} You'll hate me on the train. That's all right. I'd rather you hated me than thought it was you. | It was never you. You were the only part that was right.`,m:"I'm not going to hate you. I've tried it since you walked in."},
 {s:`B You ought to get on. They're holding the door. | Say something. Say anything. I'd stand here till they turned out the lamp.`,m:"There is one thing. It's right here. It won't come up."}
];
