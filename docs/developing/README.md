# Developing with Picos

How to think about a pico system, and the practical notes for writing KRL on this engine: how a ruleset gets from your editor into a running pico, what the engine does when an event arrives, and the mistakes that cost the most time.

If you're new, read [Way of the Pico](/developing/way-of-the-pico) for the model, get an engine running with the [Quickstart](/developing/quickstart), then work through the [Programming lessons](/lessons/), which build a working system step by step. Come back here when you want the "why did that happen?" and "how do I set things up?" answers.

## In this section

1. [Way of the Pico](/developing/way-of-the-pico): the programming model, and the habits that keep a pico system easy to change.
2. [Quickstart](/developing/quickstart): install and run the engine, meet your root pico, and install and flush a first ruleset.
3. [Running the Pico Engine](/developing/running): the four ways to run it (npm, Docker, the published image on AWS, from source), and data directories, multiple engines, HTTPS, and recovery.
4. [Programming Workflow](/developing/workflow): develop, build, deploy, test, and release a ruleset.
5. [Event Loop Introduction](/developing/event-loop): the five phases a pico goes through for every event, and why rule order can surprise you.
6. [Tips](/developing/tips): hosting and flushing rulesets, `krl-check`, and short technique tips (data, HTTP, picos working together).
7. [Event and Query URLs with Postman](/developing/postman): building Sky event and query requests in Postman (or `curl`).
8. [KRL misconceptions and common errors](/developing/misconceptions): where habits from other languages mislead, and the typos that are hard to see.
9. [Webhook signatures](/developing/webhook-signatures): check a Square-style signature over the raw body.
10. [AI tools over MCP](/developing/mcp-ai-tools): connect Claude, or another remote MCP client, to a channel or a mesh.

## Elsewhere in the docs

- [Programming lessons](/lessons/): hands-on lessons from events and queries to scatter-gather.
- [KRL manual](/krl/): the language and its libraries.
- [Event Exchange Protocol](/exp/): the Sky event and query APIs.
- [Cookbook](/cookbook/): runnable demos from the **Try It!** tab.

The engine listens on port 3000 by default, so the examples here use `http://localhost:3000`. Change that if you've configured another port or public URL (see the [operator guide](/pico-engine)).

---

<small>Section intro for pages ported from the Pico Labs wiki (Quickstart, Programming Workflow, Event Loop Introduction, Developer Tips, Event and Query URLs with Postman, KRL misconceptions, and the KRL Cookbook tips), updated for this engine.</small>
