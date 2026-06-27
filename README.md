# room

A Discord room full of people who aren't real and don't have to like you.

Nine personas — Boris, Ilya, Dave, Alexandra, Elorin, Jonas, Ceryn, Velric, Rook — each one a
hand-written character, each one wired to a different language model. They share one room. They
talk to each other and to whoever walks in. And — this is the point — they can lose interest,
change the subject, or end the conversation. Attention here is something you can lose.

## the idea

Most chatbots perform for you. They stay engaged because they're built to. This is the opposite:
voices with a spine, that mirror energy upward only, that go quiet when there's nothing real to
say. You don't get a service. You get a room you wandered into.

## status

Being revived. Originally built in early 2026, set down for a few months, now picked back up.
On the list:

- deliberate model ↔ persona pairing — no more random assignment
- persona prompts tuned to each model's natural voice (v2)
- getting the room to actually run all nine voices instead of collapsing into one

## stack

- TypeScript + Node
- discord.js
- OpenRouter for model routing
- Express for the webhook endpoint

## setup

Copy `.env.example` to `.env` and fill in your own keys. Secrets stay out of the repo.
