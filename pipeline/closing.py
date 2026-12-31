"""Sort an agency's closing text into one plain group.

The rules are read top to bottom and the first match wins. They were written
against every distinct closing text seen in Bronx ZIP 10453 for September to
November 2026, and extended once with citywide texts from January to March 2026.
A text that no rule matches goes to "other", so a new wording
is never counted as a claimed fix by accident.

Groups:
  says_fixed       the agency says the problem was corrected or the work was done
  did_not_observe  the agency looked and says it found no problem or no violation
  no_action        nothing was done: no access, not enough detail, not its job
  passed_on        sent to another agency
  work_scheduled   work or a visit is promised for later
  still_going      the case goes on: violation issued, duplicate of an open case
  other            says none of the above, or is empty

Only says_fixed and did_not_observe count as a claimed closure.
"""
import re

CLAIMED = ("says_fixed", "did_not_observe")
GROUPS = CLAIMED + ("no_action", "passed_on", "work_scheduled", "still_going", "other")

RULES = [
    # Wordings that a later, broader rule would sort wrongly.
    ("still_going", r"verify that heat or hot water was inadequate"),
    ("says_fixed", r"condition was corrected without|had been restored|indicated that the condition was corrected"
                   r"|verified that the following conditions were corrected|removed illegal postings"
                   # The survey file carries a shorter housing wording for the same kind of closure.
                   r"|verified that the complaint was addressed"),
    ("other", r"removed the stop work order"),
    # Could not get in, or gave up on the visit.
    ("no_action", r"unable to (gain )?(access|entry)|not able to gain access|(couldn't|could not) (get |gain )?access"
                  r"|unable to complete the inspection|cancelled the inspection|denied access|resulted in no access"
                  r"|couldn't confirm|could not locate"),
    ("passed_on", r"(?<!may be )referred|forwarded|will refer |you should contact|needs to be handled by"
                  r"|requested the department|asked the department"),
    ("did_not_observe", r"no violations? (was|were) (issued|cited)|no (health code )?violations? or|no health code violations"
                        r"|did not violate|didn't issue a violation|did not find|didn't find|(could not|couldn't) find"
                        r"|was not found|no graffiti was found|found no |observed no |no evidence|didn't observe"
                        r"|didn't see|passed inspection|meets its standards|in compliance|heat was not required"
                        r"|no indication of|no sewer back ?up"),
    ("still_going", r"duplicate|previously (filed|reported)|earlier complaint|already (has|exists)|still open"
                    r"|addressed under another|violations?(\(s\))? (was|were) (previously )?issued"
                    r"|issued (an? )?(\w+ ){0,5}violation|notice of violation|open violation|found violations"
                    r"|section 8 failure|corrective action repair|further investigation is required"
                    r"|check back later|is reviewing|outreach teams are working|issued a notice to the responsible"
                    r"|assigned it to"),
    ("no_action", r"didn't submit|didn't include|did not have (enough|sufficient)|did not accept"
                  r"|does not meet the criteria|no further action|no action was taken|not necessary"
                  r"|no work is necessary|inside condition|jurisdiction|inactivat"),
    ("work_scheduled", r"will send outreach|will inspect|created a work order|future project|will be repaired"
                       r"|educational outreach|periodic surveillance|criteria for repair|will notify the community board"),
    ("says_fixed", r"corrected|cleaned|repaired|made a repair|removed|restored|completed|resolved|addressed the issue"
                   r"|collected the requested|shut the running|was placed|installed|work was performed"
                   r"|performed the work|was fixed"
                   # Added after reading citywide texts from January to March 2026.
                   r"|took action to fix|plowed the area|salted the area|performed repair work"),
]
_COMPILED = [(group, re.compile(pattern, re.I)) for group, pattern in RULES]


def squash(text):
    return " ".join((text or "").split())


def group_of(text):
    """Return the group for one closing text."""
    t = squash(text)
    if not t or t.upper() == "N/A":
        return "other"
    for group, rx in _COMPILED:
        if rx.search(t):
            return group
    return "other"
