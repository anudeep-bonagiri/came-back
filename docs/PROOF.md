# Proof it runs live

Newest last. Each entry is a real run of the sponsor's tech in this project.
- `hack prove -- <command>` runs the command with .env.local loaded and records what it printed.
- `hack prove --saw "what you saw"` records a run only a person can do: a camera on your face, a phone, a device.

## 2026-12-31 00:19 PASS command: `.venv/bin/python pipeline/run.py --zip 10453 --from 2026-10-01 --to 2026-11-01 --out /tmp/cb/prove`
Commit: 3051574
Exit 0 in 6 s
```
3802 closed rows in 10453, 2026-10-01 to 2026-11-01. 3539 by lot number, 220 by address, 43 with neither.
624 chains (297 in the headline, without noise and parking).
Headline: 403 of 873 claimed closures were reported again within 30 days (46.2%).
Wrote /tmp/cb/prove/zip/10453.json
```
