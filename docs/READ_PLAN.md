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
