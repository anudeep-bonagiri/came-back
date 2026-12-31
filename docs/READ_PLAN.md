# How the 100 chains are read

Written and committed before any answer exists. December 31, 2026.

**Who reads.** Two AI models from different companies. Neither is a person, and every place that shows the number says so.

**What they see.** For each chain, the two city records in full (dates, agency, problem type, descriptor, address, ZIP, the agency's closing words). They are not told how the chains were matched, what this project claims, or which answer would help it. Each model reads alone, in batches of 20, and never sees the other's answers.

**The question.** Is the second report about the same problem as the first?
- `yes`: the same kind of problem at the same place, so the second report reads as the first one not being solved, or coming back.
- `no`: a different problem, or a different thing at that address.
- `unsure`: the two records do not settle it. The public records carry no apartment number, so this can happen.

**How it is counted.** A chain counts as a true repeat only when both models say `yes`. Everything else counts as not, `unsure` included. Also published: how often the two agree, Cohen's kappa, and how many were `unsure`.

**One run.** Nothing is read again because the result is disappointing. A batch is sent again only when its answer is missing or cannot be read. The number is published whichever way it comes out.

**What it is not.** It is not a check by a person or by a tenant. `pipeline/read.py` is still there for a person to read the same 100.

---

# Round 2

Written and committed after round 1 and before any answer of round 2. December 31, 2026.

**What round 1 said.** Both models called 59 of 100 chains a repeat. They agreed on 83, kappa 0.671. The full answers are in `data/model_read_round_1.csv`. Two causes stood out: 10 pairs were at different street addresses on one lot, and 30 had a different detail under the same problem type (mold, then pests).

**What changed.** A repeat now needs the same street address and the same detail, as well as the same lot and problem type. On the round 1 chains that rule keeps 63, of which 56 are a yes from both models and none is a no from either. That number was seen while choosing the rule, so it proves nothing by itself.

**The test.** 100 new chains made by the new rule, none from round 1, picked in the order of md5(record number + "came-back-read-2"). The same two models, the same question, the same way of counting, once.

**The pass mark.** 80 or more of 100 called a repeat by both models. Under that, the page may not call these repeats of the same problem without saying how often they are not.

---

Added later on December 31, 2026, nothing above changed. **Which models.** Reader a was Claude Sonnet 5.6 (Anthropic). Reader b was GPT-6 Sol (OpenAI) at high reasoning effort. Both rounds used the same two. Each got only the packets from `pipeline/model_read.py`, with no tools and in an empty folder.
