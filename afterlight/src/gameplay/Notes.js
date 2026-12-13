// Readable notes scattered through key locations. Reading one reveals map locations,
// which is how the player learns where to go beyond the current objective.

export const NOTES = {
  note_start: {
    title: 'Folded note, glovebox',
    text: `If you're reading this, it's me. You. The fever burned through the shelter and I woke up in the car with half my memory gone, so I'm writing things down this time.

The tank is almost dry. There's a gas station on Route 9, right across the junction. The pumps lost power weeks ago but the old ones have a hand crank.

Someone on the emergency band kept saying "Northgate." North, over the river. Get the car running. Get supplies. Get out.`,
    reveals: ['gas', 'bridge']
  },
  note_gasShop: {
    title: 'Clipboard, behind the counter',
    text: `DELIVERY LOG — ROUTE 9
Tank 2 at 30%. Power cut 14:10. Manual crank on pumps 1-4 still works, 10 litres a go, put your back into it.

Ray from Mercer Auto Repair came by for jerry cans. Said he left his spare repair kit in the bay in case anyone needed it. Two blocks east, past the precinct.

Lucky Star Diner is still standing on the west side if you need a roof.`,
    reveals: ['garage', 'diner', 'police']
  },
  note_garage: {
    title: 'Grease-stained work order',
    text: `Customer: — (left in a hurry)
Notes: engine knocking, coolant leak, misfires under load. Told him not to push it past three thousand.

To whoever finds this: the kits on the bench will get an engine running, not pretty. Scrap and tape make a decent patch if you run out.

FreshWay Market on the east side had water pallets in the stock room before the evacuation.`,
    reveals: ['market']
  },
  note_market: {
    title: 'Torn flyer, stock room',
    text: `EVACUATION NOTICE
Residents are to proceed north to the Northgate checkpoint. Bring water, food and medicine for three days. Vehicles must carry enough fuel to reach the staging area at Route 9 North (approx. 15 litres).

Handwritten underneath: Wave 101.4 is still on the air. Their transmitter has a generator. If anyone's still out there, they'll be listening.`,
    reveals: ['radio', 'pharmacy']
  },
  note_radio: {
    title: 'Broadcast log',
    text: `DAY 19 — Repeating on all bands. Convoy holding at Route 9 North staging, beyond Northgate Bridge. They leave at first light each day for anyone who reaches them.

DAY 23 — Army chained the bridge gate when they pulled back. Use bolt cutters, Harlow Hardware on the west side had a rack of them.

DAY 26 — Generator's almost out. If you hear this, answer. Please.`,
    reveals: ['hardware', 'bridge']
  },
  note_police: {
    title: 'Duty roster',
    text: `CHECKPOINT DUTY — NORTHGATE
Gate to be secured with chain and padlock on withdrawal. Keys with Sgt. Okafor (status: unknown).

Civilians attempting to cross must be turned back. Medical cases to Mercy General.

Someone has scrawled: "keys gone. cutters at Harlow's."`,
    reveals: ['hardware', 'hospital']
  },
  note_pharmacy: {
    title: 'Pharmacist\'s memo',
    text: `Antibiotics moved to the back cabinet. Purification tablets are in the drawer under the counter — one tablet per bottle of rainwater, wait thirty minutes.

Don't drink from the river. Don't drink from puddles. People got sick fast.`,
    reveals: ['hospital', 'park']
  },
  note_hospital: {
    title: 'Triage tag',
    text: `Ward 3 overflow. Supplies exhausted Day 11. Remaining staff relocated to the convoy.

On the back, in pencil: "the park on Founders St has apple trees, still fruiting. the church on the east side has rain barrels."`,
    reveals: ['park', 'church']
  },
  note_hardware: {
    title: 'Stock card, taped to the register',
    text: `BOLT CUTTERS 24" — qty 3 — moved up to the storage loft with the rest of the good stock.

Loft ladder came down on Tuesday, nobody's fixed it. Stack crates by the back if you need to get up there and DON'T stand on the shelving.

Back soon. — H.`,
    reveals: []
  },
  note_caches: {
    title: 'Scavenger\'s note, on the pallets',
    text: `Rules for the crew, since some of you keep forgetting:

1. Good stuff goes UP. Container roofs, scaffolds, anywhere the looters won't bother climbing. Fuel, meds, engine parts.
2. Tie a red rag to a pole on top so we can find our own stashes again.
3. Stack crates so you can climb, then jump. Don't jump down from the high scaffold, Marco broke his ankle doing that.

I've marked the nearest ones on your map. If you're not crew: take what you need and leave the rest.`,
    reveals: []
  },
  note_diner: {
    title: 'Order pad',
    text: `Table 6 — two coffees, never picked up.

We kept the lights on as long as we could. If you're tired, the booths in back are dry and the doors lock. Sleep passes the night faster than you'd think.`,
    reveals: ['hardware']
  }
};
