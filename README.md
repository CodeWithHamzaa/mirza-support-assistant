# Mirza Support Assistant

**A customer support assistant for online shops that shows its sources, stops at a daily spending cap, and asks the owner before it changes an order.**

[**Try the live demo**](https://codewithhamzaa.github.io/mirza-support-assistant/) · [See it inside a shop](https://codewithhamzaa.github.io/mirza-cart/)

![The customer chat on the left and the owner's side on the right](docs/screenshot.png)

> **The live demo does not call an AI model.** Scripted answers stand in for it and the costs are simulated, so it is free to try. The search, tools, spending cap and approvals are the same code that the server runs. The connection to a real model is tested against a stand-in server, not yet against a paid provider.

## What to try

1. Ask **"How much is delivery?"** and open the source under the answer.
2. Ask **"Do you sell laptops?"** The assistant says that it does not know.
3. Ask **"Cancel my order"**, use the sample order, and approve the request on the owner's side.
4. Set the cap to today's spending and send another message. The assistant stops.

In the [shop demo](https://codewithhamzaa.github.io/mirza-cart/) you can also place an order first, then track or cancel that same order here.

## What can go wrong with a support bot, and what this one does

| Risk | What this project does |
| --- | --- |
| It invents a policy | When the help articles have no match, the code replaces the model's reply with "I could not find that". |
| A surprise bill | The worst-case cost is reserved before every model call. When it does not fit under the cap, the model is not called. |
| Someone tricks it into cancelling or refunding | The model has no tool that changes an order. It can only ask the owner, and only about an order that was opened in the same chat with the right phone number. |
| The owner approves too late | The order status is checked again at approval. A shipped order stays shipped. |
| Private details leak into logs | Phone numbers, emails, card and identity numbers are masked. The model never receives the customer's address or phone number from the order. |

## How well it finds answers

`npm run eval` checks the article search. The first set of questions was used for tuning. The second set was written before the last tuning round and was never tuned on.

| | Tuning set | Unseen set |
| --- | --- | --- |
| Right article first | 53 of 57 | 14 of 20 |
| Right article in the top two (what the model reads) | 56 of 57 | 17 of 20 |
| Says "I do not know" when the articles have no answer | 16 of 16 | 6 of 6 |

This is a small test on sample articles. A real shop needs its own questions.

## Run it

You need Node.js 22, or Docker.

```bash
cp .env.example .env        # then set OWNER_KEY
docker compose up -d --build
# open http://localhost:8080 and enter the owner key on the right side
```

Without Docker:

```bash
npm ci
npm run build
OWNER_KEY="$(openssl rand -base64 32)" npm start
```

**Use a real model:** set `MODEL_BASE_URL`, `MODEL_API_KEY`, `MODEL_NAME` and the two prices in `.env`. Any server with the OpenAI chat-completions format should work, for example LiteLLM.

**Use your own shop:** edit the Markdown files in `knowledge/`, and write one small adapter for your orders with two functions, `find` and `setStatus`. The sample adapter is in [`src/server/files.ts`](src/server/files.ts).

## How it is built

```mermaid
flowchart LR
  C[Customer] --> A[Assistant]
  A -->|reserve cost| B[Daily cap]
  A <--> M[AI model]
  A -->|search| K[Help articles]
  A -->|look up| O[Orders]
  A -->|ask| P[Approval list]
  W[Owner] -->|yes or no| P
  P -->|only after yes| O
```

TypeScript, with no runtime packages. The core in `src/core` runs both on the server and in the browser demo.

## Checks

```bash
npm run type-check
npm test                # 27 tests: cap, approvals, tricked models, privacy, server
npm run test:browser    # both sides, on a computer and a phone
```

GitHub Actions runs all of this, builds the container, checks that it runs without extra rights, and publishes the demo.

## Limits

- One server process. The cap and the approvals live in a file, so two copies would not share them.
- One shop and one owner key. There are no separate staff accounts.
- Questions a person must answer are marked in the owner's list. No email or message is sent yet.
- A model could still answer a general question without searching first. The owner sees that no article was used.

## Author

**Abdul Hameed**, DevSecOps Engineer, Karachi
[LinkedIn](https://www.linkedin.com/in/abdul-hameed-b8a556453) · [GitHub](https://github.com/CodeWithHamzaa) · [abdulhameeddev01@gmail.com](mailto:abdulhameeddev01@gmail.com)

MIT license. The shop, its policies and all orders are invented.
