# WLYL teams: roles, permissions and workspaces (#594)

One company, one system, and a separate workspace for each team. A person signs in once and sees only their team's work. The rules are in one file, `lib/staff/roles.ts`; the server, the menu and the tests all read it.

## Why one system and not a separate website per team
Teams work on the same schools: sales wins one, onboarding sets it up, finance bills it, support helps it. Separate systems would mean separate copies of each school and separate sign-ins to switch off when someone leaves. A team can still get its own web address later (phase 4) without splitting the data.

## Roles

| Role | Starts on | Can do | Cannot do |
|---|---|---|---|
| **Founder** | Home | Everything | – |
| **Senior manager** | Home | Everything except the next column; manages every role below | Change prices and plan features; deactivate, delete or restore schools; manage founders or other senior managers |
| **Manager** | Home | Schools, renewals, all tickets, help guides, traffic; manages Sales, Onboarding and Support | Billing, plan changes, prices, content, system logs, audit log |
| **Sales** | Renewals | Add new schools, see schools, work on renewals, own tickets | Edit schools; open a school's students, fees or exams; change a plan |
| **Onboarding** | Schools | Add schools, edit details, open school records, send sign-in links, own tickets | Plans, bills, deleting schools |
| **Support** | Support Tickets | All tickets, help guides, see schools, send sign-in links | Open a school's students, fees or exams; plans; bills |
| **Finance** | Billing | Bills, renewals, plan and end date, own tickets | School records, prices, adding schools |
| **Content** | Master Syllabus | Syllabus, library, question bank, newspaper, quiz, guides, own tickets | Schools |
| **Technical** | Watchline | Errors, requests, traffic, own tickets | School records, plans, content |

Finance, Content and Technical were added to the teams first asked for, because that work already exists in Platform Admin.

"Own tickets" means their team's tickets and any ticket given to them. A ticket shows the contact details needed to answer it.

## Rules
1. Every platform API names the permission it needs. Without a role, or with an unknown one, everything is refused.
2. A role change or a switch-off works on the person's next click.
3. Nobody can give access they do not have, or manage someone at their own level. Only founders can.
4. Nobody can change their own access, so there is always a founder.
5. Switching a person off signs them out and returns their open tickets to the team.
6. Adding, changing and resetting staff is in the Audit Log.
7. Platform admins who existed before roles became **founders**. Founders should give each of them the right role after release.

## Tickets between teams
- A plan or billing question goes to **Finance**; everything else starts at **Support**.
- A ticket has a team and an owner. The first person to answer an unowned ticket owns it; handing it to another team clears the owner.
- **Pass up**: manager → senior manager → founder, always with a private note. Passed-up tickets are first in the list, and everyone at that level gets an email. If nobody works at that level, it goes to the next one.

## The founder's five minutes
**Home** shows only what needs a founder: tickets waiting for their decision with the team's note, late work per team, plans ending in 30 days and schools not set up. Managers have the same page for what is passed up to them.

## Demo School
Support, sales, onboarding and technical can sign in to a school with invented data on the test website and repeat what the customer did. A manager enters the address and sign-ins once in **Demo School** (`scripts/setup-test-school.js` can create such a school in a test database). Every ticket links to it. The live website is refused, and a real school's sign-in must never be entered.

## Adding a feature later
Add a permission, give it to roles, add the page and menu item, and use `requirePlatformAdmin('<permission>')` in the API. A page or API without a permission stays closed, and the tests fail.

## Phases

| Phase | What | Status |
|---|---|---|
| 1 | Roles, permissions, workspaces, Team screen, ticket teams, owners and pass-up, Home, Demo School | Built in #594 |
| 2 | Sales leads pipeline (#592) under the Sales role; a won lead becomes an onboarding job with an owner and checklist | Planned; #592 is separate work |
| 3 | Automatic pass-up of late tickets, a daily summary email, approval for discounts and deletions | Planned |
| 4 | Schools assigned to a person or region, two-step sign-in for staff, a web address per team, role changes from the screen instead of code | Planned; useful once teams have several people |

## Decide before phase 3
- Should managers see bills? Today only finance, senior managers and founders can.
- How fast must each kind of ticket be answered?
- Which discounts need approval, and from whom?
