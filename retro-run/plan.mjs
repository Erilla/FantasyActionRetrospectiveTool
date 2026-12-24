const zalgo=(s,m)=>[...s].map((c,i)=>c===' '?c:c+m[i%m.length]).join(''); const M=['\u0337\u0301\u0317\u0310','\u0336\u0302\u0323\u0308','\u0335\u0303\u0331\u030a\u0316'];
export const GLITCH_NAME=zalgo('Nadia',M), GLITCH_CARD=zalgo('The legacy basket service is cursed',M);
export const BOTS=[['Dev','knight'],['Hannah','cleric'],['Olu','ranger'],['Sofia','mage'],['Ben','rogue'],['Ingrid','knight'],['Rafael','mage'],['Mei','ranger'],['Jonas','cleric'],['Nadia','rogue']];
export const CARDS={
 pair1:['treasure','Priya','Pairing on the new checkout paid off'],pair2:['treasure','Hannah','Loved pairing with Dev on the payment form'],pair3:['treasure','Ben','Mob session on checkout unblocked us fast'],
 rel1:['treasure','Tom','Zero rolbacks this sprint!'],rel2:['treasure','Olu','Release went out Tuesday with no drama'],support:['treasure','Sofia','Support tickets down by a third since the address fix'],
 guide:['treasure','Mei','New starter guide made my first week easy'],design:['treasure','Elena','Design reviews twice a week are working'],sync:['treasure','Elena','Wednesday syncs keep design and dev aligned'],flag:['treasure','Yuki','Rewrite went live behind a flag, easy to switch off'],
 e2e1:['monster','Dev','Checkout end-to-end tests fail at random'],e2e2:['monster','Ingrid','Flaky e2e tests again, I re-ran CI 6 times on Thursday'],e2e3:['monster','Rafael','CI is red half the time and nobody trusts it'],e2e4:['monster','Tom','Test suite takes 40 minutes'],
 meet1:['monster','Jonas','Too many meetings on Wednesdays'],meet2:['monster','Hannah','Wednesday is nothing but meetings'],vouch1:['monster','Sofia','Scope of the voucher story grew every day'],vouch2:['monster','Olu','Vouchers: requirements changed three times mid-sprint'],
 staging:['monster','Ingrid','Staging was down for two days'],oncall:['monster','Nadia','Nobody knew who was on call over the weekend'],basket:['monster','Marcus',GLITCH_CARD],laptop:['monster','Ben','Setting up my new laptop took a whole day'],dash:['monster','Sofia','Nobody owns the payments dashboard'],
 rota1:['quest','Rafael','Write down an on-call rota'],rota2:['quest','Nadia','On-call rota with a named backup'],block1:['quest','Jonas','Make Wednesday afternoons meeting-free'],block2:['quest','Marcus','No-meeting block once a week'],
 demo1:['quest','Mei','Record a short demo every sprint'],demo2:['quest','Priya','Demo to support before each release'],quar:['quest','Yuki','Quarantine flaky tests and fix two a week'],flags:['quest','Dev','Try feature flags for every risky change']};
export const EDITS={rel1:'Zero rollbacks this sprint!',staging:'Staging was down for two days before the demo'};
/** [voter, card, gold, silver, copper] */
export const VOTES=[
 ['Priya','e2e1',1,0,0],['Priya','rota1',0,1,0],['Priya','pair1',0,1,1],['Priya','vouch1',0,1,1],['Priya','demo1',0,0,1],
 ['Tom','e2e1',1,1,0],['Tom','quar',0,1,1],['Tom','rel1',0,1,1],['Tom','staging',0,0,2],
 ['Elena','sync',1,0,0],['Elena','design',0,1,1],['Elena','demo1',0,1,2],['Elena','vouch1',0,1,1],
 ['Marcus','meet1',1,0,1],['Marcus','block1',0,1,2],['Marcus','basket',0,2,0],
 ['Yuki','quar',1,0,1],['Yuki','flag',0,1,2],['Yuki','e2e1',0,2,1],
 ['Dev','e2e1',1,1,1],['Dev','flags',0,1,1],['Dev','pair1',0,1,2],
 ['Hannah','meet1',1,1,1],['Hannah','block1',0,1,2],['Hannah','pair1',0,1,1],
 ['Olu','vouch1',1,1,1],['Olu','dash',0,1,2],['Olu','rel1',0,1,1],
 ['Sofia','vouch1',1,1,0],['Sofia','dash',0,1,2],['Sofia','support',0,1,2],
 ['Ben','laptop',1,0,2],['Ben','pair1',0,2,1],['Ben','e2e1',0,1,1],
 ['Ingrid','staging',1,1,1],['Ingrid','e2e1',0,2,2],['Ingrid','laptop',0,0,1],
 ['Rafael','rota1',1,1,1],['Rafael','oncall',0,1,2],['Rafael','e2e1',0,1,1],
 ['Mei','guide',1,1,1],['Mei','demo1',0,1,2],['Mei','laptop',0,1,1],
 ['Nadia','oncall',1,1,1],['Nadia','rota1',0,1,1],['Nadia','staging',0,1,2]];
/** What is agreed at each topic: [who, action, owner]. */
export const PLEDGES={e2e1:[['Tom','Split the test suite so CI finishes in 15 minutes','Ingrid'],['Dev','Turn off the five flakiest tests by Friday','Dev']],vouch1:[['Sofia','Agree voucher scope before the sprint, park later changes','Sofia']],
 rota1:[['Priya',null,'Rafael']],staging:[['Ingrid','Ask for an alert when staging goes down','Platform team']],block1:[['Hannah',null,'']],demo1:[['Elena',null,'Mei']],quar:[['Yuki',null,'Yuki']],dash:[['Olu','Find an owner for the payments dashboard','']]};
