# game-app notes
What it does: see README.md. Driven in Chrome: boot → briefing → c1m1 won by the bot → debrief → next → quit;
four skirmishes (one by ATLAS); a real LLM expansion; launch failure; cancel while loading; settings over a mission; restart;
all /api calls blocked; context loss.
Relies on: menu screens that call `speakLine` and read `state.expansion`; view systems that free their own geometry.
