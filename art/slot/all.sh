cd "$(dirname "$0")"
LIMIT=120 node render.mjs "job=base&n=400&res=1600&max=100"
for j in bulb0 bulb1 bulb2 neon0 neon1 btn0 btn1; do LIMIT=90 node render.mjs "job=$j&n=220&res=1600&max=70&exp=1"; done
LIMIT=300 node render.mjs "job=lever&n=160&res=1600"
LIMIT=200 node render.mjs "job=icons&n=200&res=288"
LIMIT=300 node render.mjs "job=gems&n=350&res=288"
for k in common uncommon rare epic legendary radiant mystique; do LIMIT=200 node render.mjs "job=chest&n=240&res=520&kinds=$k"; done
LIMIT=300 node render.mjs "job=forge&n=500&res=760&part=anvil,ingot&nolit=1"
LIMIT=300 node render.mjs "job=forge&n=200&res=760&part=hammer"
