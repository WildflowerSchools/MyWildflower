// Text from Amy Gips's Wildflower School Facilities Toolkit v41 (Google Sheet), generated verbatim.
// Edit here to change wording; keep business rules in calc.ts.
// Never type a tab number: write ${tab("afford")} (see steps.ts) so the numbers follow the tab order.
import { tab, Tab, Tabs, tabRange } from "./steps";

export const CONTENT = {
 "startHere": {
  "title": "Wildflower School Facilities Toolkit",
  "whatFor": "What this is for: Planning, finding and leasing a space for your school. Its a planning tool. Run your numbers through your school budget, and confirm zoning, licensing and lease terms with the right people before you sign.",
  "whatToDo": "What to do: Work through the tabs in order. Yellow cells are yours to fill in.",
  "intro": `The tabs follow the steps a school goes through. The two Prework tabs and ${tabRange("school", "loi")} are where you do the work, from groundwork to your offer. ${Tabs("lease", "after")} are reference for the lease and after you sign.`,
  "steps": [
   {
    "n": 1,
    "step": "Know what you need",
    "what": "Enrollment, budget, how much space and when you need to sign the lease. Name roles and responsibilities, list your must-haves and research your state's licensing rules.",
    "where": `Prework 1, ${tab("timeline")}, Prework 2, ${tab("school")}`
   },
   {
    "n": 2,
    "step": "Look for spaces",
    "what": "Search online listings (for example LoopNet and Crexi) and ask your community: churches, community centers, other schools and families often know of space.",
    "where": `${Tab("search")}`
   },
   {
    "n": 3,
    "step": "Engage a real estate broker",
    "what": "A tenant's commercial broker finds spaces, tours with you and negotiates for you. The landlord usually pays the broker's fee, so it shouldn't cost the school anything. Confirm this up front. Line up a lawyer and contractor early too.",
    "where": "Prework 1"
   },
   {
    "n": 4,
    "step": "Screen each address",
    "what": "Check the CDFI map, call the city zoning office and check the rough cost before you visit. Focus on spaces already zoned for a school.",
    "where": `${Tab("search")}`
   },
   {
    "n": 5,
    "step": "Visit the best options",
    "what": "Bring a contractor if you can. Rate the 10 checks.",
    "where": `${Tab("visit")}`
   },
   {
    "n": 6,
    "step": "Get building, licensing and cost answers",
    "what": "Ask the building department and licensing office. Get at least two contractor quotes that separate what's required to get licensed and open from what's nice to have. Sunlight requires two quotes for renovation loans.",
    "where": `${Tabs("visit", "reno")}`
   },
   {
    "n": 7,
    "step": "Check the numbers against your budget",
    "what": "Enter the landlord's offer. The cost of a space has three parts: rent, costs on top of rent (on an NNN lease you also pay taxes, insurance and shared upkeep), and the renovations needed to get licensed and open, after landlord money. Run all three through your school budget; your budget decides what you can afford. As a guideline, Wildflower suggests the cost of the space stay around 16% of revenue every year of the lease. A space can have affordable rent and still not work if the renovations cost more than you can pay.",
    "where": `${Tab("afford")}`
   },
   {
    "n": 8,
    "step": "Check in with Wildflower facilities support",
    "what": "Share your shortlist before you make an offer. Wildflower facilities support should be part of your landlord negotiations from here on.",
    "where": ""
   },
   {
    "n": 9,
    "step": "Send a letter of intent",
    "what": `Start from the sample LOI and your offer on ${tab("loi")}. Send it to Wildflower facilities support first. Send the landlord the Wildflower landlord brochure with it.`,
    "where": `${Tab("loi")}`
   },
   {
    "n": 10,
    "step": "Negotiate and sign the lease",
    "what": "Have Wildflower facilities support help with negotiations. Check the lease against the lease checklist. Have a lawyer review it before you sign. Your board approves it, and you sign in the school's legal name (the nonprofit or company), never your own.",
    "where": `${Tab("lease")}`
   },
   {
    "n": 11,
    "step": "Renovate, get licensed and open",
    "what": "Do the renovations, pass inspections, get your license. Record key lease dates.",
    "where": `${Tab("after")}`
   }
  ],
  "factors": [
   {
    "n": 1,
    "factor": "Is it in a CDFI investment area?",
    "what": "Spaces outside a CDFI investment area may not qualify for Sunlight or other CDFI loans. Check the CDFI map first.",
    "where": `${Tab("search")}`
   },
   {
    "n": 2,
    "factor": "Is it already zoned for a school?",
    "what": "Look for spaces where a school is already allowed. Wildflower strongly discourages spaces that need a hearing, variance or rezoning: it can take months, may not be approved, and you can end up paying for a space you can't use. Sunlight loan funds are not released until the space is zoned for your school, in writing.",
    "where": `${Tabs("search", "visit")}`
   },
   {
    "n": 3,
    "factor": "Can it be licensed for your enrollment?",
    "what": "Enough classroom square feet per child, bathrooms close by, and outdoor space or a nearby park that meets your state's rules.",
    "where": `Prework 2, ${tab("visit")}`
   },
   {
    "n": 4,
    "factor": "How much renovation to get licensed and open?",
    "what": "Changing a building to a school can require sprinklers, a fire alarm, exits or an accessible bathroom. Separate what's required to get licensed and open from nice-to-haves that can wait. Find out before you negotiate, and how much the landlord will pay.",
    "where": `${Tabs("visit", "reno")}`
   },
   {
    "n": 5,
    "factor": "Rent plus additional costs",
    "what": "Gross lease: rent includes taxes, insurance and upkeep. NNN lease: you pay rent plus your share of those (NNN and CAM), and they can go up. Compare the total cost of the space, not just rent.",
    "where": `${Tabs("search", "afford")}`
   },
   {
    "n": 6,
    "factor": "Does it work in your budget?",
    "what": "Run rent, costs on top of rent and renovations through your school budget. As a guideline, the cost of the space should stay around 16% of revenue every year of the lease, not just year 1.",
    "where": `${Tabs("school", "afford")}`
   },
   {
    "n": 7,
    "factor": "Lease terms",
    "what": "Rent that starts when you open (at the least, not before you're licensed), small yearly increases, renewal options, and never a personal guarantee.",
    "where": `${Tabs("loi", "lease")}`
   },
   {
    "n": 8,
    "factor": "Timing",
    "what": "Can zoning, renovations and licensing all happen before your opening date?",
    "where": "Timeline"
   },
   {
    "n": 9,
    "factor": "Location and fit",
    "what": "Safe drop-off, compatible neighbors, natural light, and space that works for a Montessori classroom.",
    "where": `${Tab("visit")}`
   },
   {
    "n": 10,
    "factor": "Size and room to grow",
    "what": "Big enough for your enrollment now, without paying for much more space than you need.",
    "where": `${Tabs("school", "search")}`
   }
  ],
  "groundRules": [
   "Never sign a personal guarantee.",
   "Have a lawyer review the lease before you sign. The lease is signed in the school's legal name, with your board's approval.",
   "As a guideline, keep the cost of the space (rent, NNN, CAM, utilities, repairs) around 16% of revenue in every year of the lease, not just year one. Run the numbers through your budget.",
   "Find out what it costs to make a space licensable before you negotiate. Get at least two contractors to walk it and quote. Have a lawyer review a contractor's contract before you sign it, too.",
   "Fund what's required to get licensed and open first. Nice-to-haves can wait until you can afford them.",
   "Keep at least three spaces in play. Having other options is your leverage.",
   "Rent should ideally start when you open, not when you sign. At the least, not until you're licensed.",
   "Look for spaces already zoned for a school. Avoid spaces that need a hearing, variance or rezoning. If you still consider one, work with a land-use lawyer.",
   "Confirm zoning and licensing before you sign, or have the right to walk away if they fall through.",
   "Sunlight loan funds are not released until the space is zoned for your school, confirmed in writing by the city.",
   `Check every address on the CDFI map first: the link is on ${tab("search")}. Spaces outside a CDFI investment area may not qualify for Sunlight or other CDFI loans.`,
   "Don't pay for the landlord's building. The roof, structure and main building systems are the landlord's job.",
   "If the landlord promises something (work, a loan, a rent break), get it written into the lease.",
   "Plan for delays and extra costs. Early estimates almost always come in low.",
   "Involve Wildflower facilities support in your landlord negotiations, and send landlords the Wildflower landlord brochure."
  ],
  "checkIns": [
   {
    "when": "Check-in 1: Shortlist",
    "what": `When you have 2 or 3 spaces you like. Share ${tabRange("search", "afford")}.`
   },
   {
    "when": "Check-in 2: Letter of intent",
    "what": `Before you send or sign one. Share the draft LOI and ${tab("loi")}. Facilities support should be part of your landlord negotiations.`
   },
   {
    "when": "Check-in 3: Lease",
    "what": "Before your board approves it. Share the lease and your lawyer's comments."
   },
   {
    "when": "Anytime",
    "what": "If rent gets hard to pay, the landlord sends a notice, or you're thinking about moving or growing. Talk to your lawyer too, especially before you answer a notice from the landlord."
   }
  ],
  "glossary": [
   {
    "term": "Letter of intent (LOI)",
    "meaning": "A short, usually non-binding offer that sets out the main deal terms before the full lease is written. Some clauses in it can be binding, such as exclusivity, confidentiality and a deposit."
   },
   {
    "term": "NNN (triple net)",
    "meaning": "A lease where you pay rent plus your share of the building's property taxes, insurance and upkeep. Also used for the taxes-and-insurance charge itself."
   },
   {
    "term": "CAM",
    "meaning": "Common area maintenance: your share of upkeep for shared spaces like hallways, parking, landscaping and snow removal."
   },
   {
    "term": "Tenant improvement (TI) allowance",
    "meaning": "Money the landlord puts toward renovating the space for you."
   },
   {
    "term": "Required vs nice-to-have renovations",
    "meaning": "Required: work the city or licensing office needs before you can open. Nice to have: improvements you want but could open without; these can wait or be done in phases."
   },
   {
    "term": "Zoning letter",
    "meaning": "The city's written confirmation of a property's zoning and whether your use is allowed there."
   },
   {
    "term": "Personal guarantee",
    "meaning": "A promise that a person will pay if the school can't. Never sign one."
   },
   {
    "term": "Contingency",
    "meaning": "Extra money set aside for costs you can't predict yet."
   }
  ]
 },
 "prework1": {
  "whatFor": "What this is for: The groundwork before you look at spaces: about your school, roles and responsibilities, and your team.",
  "whatToDo": "What to do: Fill in your school's basics and opening date, name who holds each part of the search and start lining up your team. Next: Timeline, which works back from your opening date.",
  "licensedNote": "Licensed programs have extra rules on space, bathrooms and outdoor areas.",
  "openingNote": "Your timeline below works back from this date.",
  "rolesIntro": "Wildflower uses the advice process: whoever holds a decision asks for advice from the people it affects and people with expertise, then decides. Name who holds each role so nothing falls through. One person can hold several roles.",
  "roles": [
   {
    "role": "Facilities lead",
    "who": "Teacher Leader 1",
    "bigPicture": "Keeps the search on track and holds the final choice of space through the advice process.",
    "year0": "Runs the timeline and next steps, keeps this toolkit current, and brings the shortlist and offer to Wildflower.",
    "onceOpen": "Plans for future space needs, renewals and growth.",
    "adviceFrom": "Board, Wildflower facilities support"
   },
   {
    "role": "Classroom and program needs",
    "who": "Teacher Leader 2",
    "bigPicture": "Makes sure the space works for children and a Montessori classroom.",
    "year0": "Sets the must-haves and judges each space for fit, outdoor space, light and accessibility. Guides the classroom layout.",
    "onceOpen": "Looks after the learning environment and classroom improvements.",
    "adviceFrom": "Other Teacher Leaders, families"
   },
   {
    "role": "Numbers and financing",
    "who": "",
    "bigPicture": "Makes sure the space fits the school's budget for the whole lease.",
    "year0": `The guideline check on ${tab("afford")}, running the numbers through the budget, and renovation funding and financing with Wildflower and Sunlight.`,
    "onceOpen": "Tracks rent and facilities costs against the budget each year.",
    "adviceFrom": "Treasurer, Wildflower facilities support"
   },
   {
    "role": "Landlord and broker contact",
    "who": "",
    "bigPicture": "One voice to the landlord.",
    "year0": "Works with the broker, sets up visits, sends the Wildflower landlord brochure and the LOI. Negotiates with Wildflower facilities support involved.",
    "onceOpen": "The day-to-day landlord relationship: requests, notices and renewals.",
    "adviceFrom": "Wildflower facilities support"
   },
   {
    "role": "Zoning, building and licensing",
    "who": "",
    "bigPicture": "Makes sure the space can legally be a school.",
    "year0": "Calls the zoning office, building department and licensing office. Gets zoning in writing. Tracks permits and inspections.",
    "onceOpen": "Keeps the license, permits and inspections current.",
    "adviceFrom": "A TL who has opened in your state"
   },
   {
    "role": "Renovations",
    "who": "",
    "bigPicture": "Gets the space ready on budget and on time.",
    "year0": "Gets at least two contractor quotes, and manages the architect, permits and renovation schedule.",
    "onceOpen": "Major repairs and improvements.",
    "adviceFrom": "Contractor, landlord"
   },
   {
    "role": "Board and legal",
    "who": "",
    "bigPicture": "Makes sure what the school signs is sound and approved.",
    "year0": "Board approval of the LOI and lease, and the lawyer's review.",
    "onceOpen": "Lease amendments, renewals and any disputes.",
    "adviceFrom": "Board chair, lawyer"
   },
   {
    "role": "Families and community",
    "who": "",
    "bigPicture": "Keeps families and neighbors connected to the school's space.",
    "year0": "Updates families and partners on the search and the opening.",
    "onceOpen": "Community use of the space and relationships with neighbors.",
    "adviceFrom": ""
   }
  ],
  "timelineIntro": `Start from your opening date and work back. The weeks come from the timing assumptions on ${tab("school")}. They assume a fairly quick project with light renovations, so adjust them to match what your city, licensor and contractor tell you. Red means the date has passed and it isn't done.`,
  "milestones": [
   {
    "name": "Start looking for space",
    "who": "Facilities lead",
    "notes": "Research your state's licensing rules first (Prework 2)."
   },
   {
    "name": "Zoning confirmed in writing",
    "who": "Zoning, building and licensing",
    "notes": "Before you agree on a letter of intent, and always before you sign."
   },
   {
    "name": "Agree on a letter of intent",
    "who": "Landlord and broker contact",
    "notes": `Wildflower facilities support helps negotiate. See ${tab("loi")}.`
   },
   {
    "name": "Lease negotiated, due diligence and lawyer review done",
    "who": "Board and legal",
    "notes": `Allow several weeks. Check the lease against ${tab("lease")}.`
   },
   {
    "name": "Board approves the lease",
    "who": "Board and legal",
    "notes": ""
   },
   {
    "name": "Sign the lease",
    "who": "Facilities lead",
    "notes": "Zoning confirmed in writing before you sign."
   },
   {
    "name": "Design done and building permit applied for",
    "who": "Renovations",
    "notes": `Tight if the city treats this as a change of use or needs sprinklers or new exits: permit review can take 1 to 3 months. Adjust the timing on ${tab("school")}.`
   },
   {
    "name": "Contractor selected (after at least two quotes) and contract signed",
    "who": "Renovations",
    "notes": ""
   },
   {
    "name": "Building permit issued, renovations start",
    "who": "Renovations",
    "notes": ""
   },
   {
    "name": "Renovation spending and schedule checked each month",
    "who": "Numbers and financing",
    "notes": "From the start of renovations until they're done. Compare spending with the budget."
   },
   {
    "name": "Apply for your license",
    "who": "Zoning, building and licensing",
    "notes": "Ask your licensor how early you can apply."
   },
   {
    "name": "Renovations complete",
    "who": "Renovations",
    "notes": ""
   },
   {
    "name": "Fire inspection passed",
    "who": "Zoning, building and licensing",
    "notes": ""
   },
   {
    "name": "Certificate of occupancy",
    "who": "Zoning, building and licensing",
    "notes": ""
   },
   {
    "name": "Licensing inspection passed",
    "who": "Zoning, building and licensing",
    "notes": ""
   },
   {
    "name": "Furniture and materials set up",
    "who": "Classroom and program needs",
    "notes": ""
   },
   {
    "name": "License issued",
    "who": "Zoning, building and licensing",
    "notes": ""
   },
   {
    "name": "First day of school",
    "who": "Facilities lead",
    "notes": ""
   }
  ],
  "charterMilestones": [
   {
    "name": "Facility questionnaire or plan sent to authorizer",
    "who": "Facilities lead",
    "notes": "Enter weeks from your authorizer's deadlines."
   },
   {
    "name": "Facility contingency budget sent to authorizer",
    "who": "Numbers and financing",
    "notes": "Your plan for facility delays and extra costs."
   },
   {
    "name": "Signed lease (and any attorney's letter) sent to authorizer",
    "who": "Board and legal",
    "notes": ""
   },
   {
    "name": "Certificate of occupancy sent to authorizer",
    "who": "Zoning, building and licensing",
    "notes": "Right after you receive it."
   },
   {
    "name": "Authorizer's pre-opening site visit",
    "who": "Facilities lead",
    "notes": ""
   },
   {
    "name": "Authorizer's OK to open",
    "who": "Facilities lead",
    "notes": ""
   }
  ],
  "teamIntro": "Line up a lawyer and a contractor before you agree on a letter of intent, not after. Ask other Wildflower schools and your community for referrals.",
  "team": [
   "Real estate broker (represents you; the landlord usually pays)",
   "Real estate lawyer",
   "Architect or designer",
   "General contractor",
   "Code consultant or building inspector",
   "Insurance broker",
   "Other"
  ],
  "options": {
   "program": [
    "Toddler (0-3)",
    "Primary (3-6)",
    "Elementary (6-12)",
    "Adolescent (12-15)",
    "Mixed"
   ],
   "schoolType": [
    "Independent",
    "Charter",
    "Public partnership",
    "Other"
   ],
   "licensed": [
    "Yes",
    "No",
    "Don't know"
   ],
   "milestoneStatus": [
    "Not started",
    "In progress",
    "Done",
    "N/A"
   ],
   "teamStatus": [
    "Not started",
    "Contacted",
    "Selected"
   ]
  }
 },
 "prework2": {
  "whatFor": "What this is for: Everything a space has to have: your state's licensing rules, and your school's must-haves and nice-to-haves.",
  "whatToDo": `What to do: Answer these once, before you look at spaces. The numbers feed ${tab("school")} and the checks on ${tab("visit")}. Next: fill in your school's numbers on ${tab("school")}.`,
  "links": [
   {
    "label": "Licensing by State (Connected)",
    "url": "https://connected.wildflowerschools.org/series/4530813-series-licensing-by-state",
    "note": "Some states have guides from our former regional site team. Check here first."
   }
  ],
  "aiGuideNote": "Zoning, licensing and building rules vary widely by city and state. As a national network, Wildflower doesn't have guidance for every location. The licensing guide for your city (on Prework 2) is made with AI from official city and state sources. Treat it as a starting point and confirm the details directly with each office.",
  "cityGuideIntro": "This guide is made with AI, and AI can be wrong. Treat it as a starting point: do your own research, and confirm every rule with the licensing office, the zoning office and the building department before you rely on it.",
  "connectNote": "Ask Wildflower to connect you with a TL who has opened in your state.",
  "licensingCall": "We're planning a Montessori school for about [number] children ages [ages]. Can you walk us through your rules on square feet per child, bathrooms, exits, outdoor space and parking?",
  "licensing": [
   {
    "topic": "Square feet per child",
    "question": "What is the minimum number of classroom square feet per child required by the licensing agency? Wildflower recommends at least 50 for a Montessori environment, but you must follow state minimums."
   },
   {
    "topic": "Classroom size: group size",
    "question": "What is the maximum number of children in one group or classroom? This sets how many classrooms you need."
   },
   {
    "topic": "Classroom size: multi-age groups",
    "question": "Can children of different ages share a classroom (for example a 3 to 6 room)? If so, which ratio and group size apply?"
   },
   {
    "topic": "Toilets",
    "question": "How many toilets are required for your number of children? Enter children per toilet."
   },
   {
    "topic": "Outdoor: on site or a park",
    "question": "Does the licensing agency require outdoor play space attached to the school, or can a nearby city park count? Does it have requirements for the park?"
   },
   {
    "topic": "Outdoor: square feet per child",
    "question": "How many square feet of outdoor play space per child are required?"
   },
   {
    "topic": "Outdoor: fencing and equipment",
    "question": "Does the outdoor area need a fence, and how high? Are specific equipment or surfaces required?"
   },
   {
    "topic": "Floors",
    "question": "Which floors can children be on? Many states limit young children to the ground floor or a floor with its own exit to the outside."
   },
   {
    "topic": "Bathrooms: location and adults",
    "question": "Do bathrooms need to be in or next to the classroom? Do adults need a separate bathroom from children?"
   },
   {
    "topic": "Exits and accessibility",
    "question": "How many exits are required for your size? Do you need to be ADA compliant? Check both licensing and zoning requirements."
   },
   {
    "topic": "Parking and drop-off",
    "question": "Are there requirements for the number of parking spaces or drop-off and pick-up loading zones? Check both licensing and zoning requirements."
   },
   {
    "topic": "Food and kitchen",
    "question": "What are the rules if you serve meals or snacks? Is a commercial kitchen required?"
   },
   {
    "topic": "Charter schools: authorizer facility rules",
    "question": "Does your authorizer have facility requirements, such as square feet per student, site approval or a visit before opening, a minimum lease length, or limits on sharing a building?"
   }
  ],
  "staffingNote": "Staffing rules (ratios, teacher and director qualifications) are in your state's licensing guide.",
  "requirementsIntro": `Your state's rules above are already must-haves. Add what your school needs on top of them. Square feet for must-haves are added to the space you need on ${tab("school")}. Check every space against this list on ${tab("visit")}. Change, add or delete rows to fit your school.`,
  "outdoorOptions": [
   "Required on site",
   "A nearby park can count",
   "Not required",
   "Don't know"
  ]
 },
 "ourSchool": {
  "whatFor": "What this is for: How much space you need and a guideline for what to spend on it. Every other tab uses these numbers.",
  "whatToDo": `What to do: Fill in the yellow cells. Your results are in the green section. Next: screen spaces on ${tab("search")}.`,
  "notes": {
   "children": "Fill in years 1-5. Later years stay at year 5.",
   "tuition": "Tuition plus any public funding per child, after financial aid.",
   "otherRevenue": "Only grants or fundraising that comes in reliably every year.",
   "otherSpaces": "The must-haves with square feet on your list on Prework 2 (entry, office, storage and so on).",
   "tuitionRevenue": "Children times tuition per child, rising each year.",
   "totalRevenue": "Tuition plus other reliable money. You can also fill this line in from your budget.",
   "spaceNeeded": "Indoor square feet for your classroom(s), bathrooms and the other spaces you chose (see row 20).",
   "range": "Smaller than the low number is too tight. Much bigger means paying for space you don't need.",
   "withNice": "The space you need plus the nice-to-haves on Prework 2 that need their own space.",
   "toilets": "Confirm with your licensor and plumbing code.",
   "outdoor": "Confirm with your licensor. Some states let you use a nearby park.",
   "guideline": "The guideline applied to year 3 revenue: rent, NNN, CAM, utilities and repairs. A reference point. Your budget decides what you can afford."
  },
  "assumptionNotes": {
   "38": "Source: Wildflower Facilities Lessons Learned. A guideline, not a rule. Rent, NNN, CAM, utilities and repairs.",
   "39": "Years this close to the guideline show amber.",
   "40": "",
   "41": "Wildflower recommends at least 50 for a Montessori environment. You must also meet your state's minimum (row 55).",
   "42": "The must-haves with square feet on Prework 2.",
   "43": "",
   "44": "",
   "45": "",
   "46": "",
   "47": "Wildflower schools with one classroom of about 25 children typically use 2,000-3,000 sq ft.",
   "48": "From your state's licensing rules (Prework 2).",
   "49": "From your state's licensing rules (Prework 2).",
   "50": "Inspections, then waiting for the license after the certificate of occupancy. Ask your licensor.",
   "51": "Typical for a small storefront buildout. Ask your contractor.",
   "52": "The tight spot: the permit is applied for 2 weeks after signing and issued 2 weeks after that. That's fine when the renovation is small. If the city treats it as a change of use, or needs sprinklers or new exits, the permit review alone can take 1 to 3 months, and everything after it slips. Adjust this to what your city and contractor tell you.",
   "53": "Negotiation, due diligence, the lawyer's review and board approval.",
   "54": "Start earlier if spaces zoned for schools are hard to find in your area.",
   "55": "From your state's licensing rules (Prework 2).",
   "64": `Taxes, insurance and shared upkeep (CAM). Planning assumption; replace with the landlord's numbers on ${tab("afford")}.`,
   "65": "Some costs passed through on top of rent. Planning assumption.",
   "66": "Rent includes taxes, insurance and upkeep.",
   "67": `Electric, gas, water and internet. Planning assumption; replace with real numbers on ${tab("afford")}.`
  },
  "assumptionLabels": {
   "38": "Guideline: cost of the space, % of revenue",
   "39": "Close to the guideline (points below)",
   "40": "Yearly increase in tuition and costs",
   "41": "Classroom sq ft per child",
   "42": "Other spaces besides classrooms (sq ft)",
   "43": "Number of bathroom rooms",
   "44": "Sq ft per bathroom room",
   "45": "Walls and hallways (extra %)",
   "46": "Low end of range (% of space needed)",
   "47": "High end of range (% of space needed)",
   "48": "Children per toilet",
   "49": "Outdoor sq ft per child",
   "50": "Months for licensing inspections and approval",
   "51": "Months for construction",
   "52": "Months for design and permits",
   "53": "Months from letter of intent to signed lease",
   "54": "Months to search and visit spaces",
   "55": "Licensing minimum: classroom sq ft per child",
   "64": "NNN lease: costs on top of rent (% of rent)",
   "65": "Modified gross lease: costs on top of rent (% of rent)",
   "66": "Gross lease: costs on top of rent (% of rent)",
   "67": "Utilities estimate ($ per sq ft per year)"
  }
 },
 "search": {
  "whatFor": "What this is for: Screen spaces you find online before you spend time visiting.",
  "whatToDo": `What to do: Add each space you find, check the CDFI map and call the zoning office. Visit the spaces marked Visit. Next: ${tab("visit")} when you visit.`,
  "cdfiWarning": "Check every address on the CDFI map first. Spaces outside a CDFI investment area may not qualify for Sunlight or other CDFI loans.",
  "cdfiUrl": "https://amis.cdfifund.gov/s/cims-public?c__program=CDFI-NACA",
  "cdfiNote": "The CDFI Fund's free mapping tool. Search the address and see whether its census tract qualifies.",
  "zoningCall": "We want to run a small Montessori school for about [number] children at [address]. Is a school already allowed here, without a hearing, variance or rezoning? Can you confirm it in writing?",
  "help": {
   "Listing link": "Where you found it, for example LoopNet, Crexi or a broker's site.",
   "In a CDFI investment area?": "Check the address on the CDFI map above. If not, talk to Wildflower facilities support before going further: you may not qualify for Sunlight or other CDFI loans.",
   "What it was used for before": "Prior use affects how much renovation is needed.",
   "Rentable sq ft": "The square feet you pay rent on. Often includes a share of hallways and lobbies.",
   "Size compared with what you need": `Uses the space you need from ${tab("school")}.`,
   "Lease type": "NNN (triple net): you pay rent plus your share of taxes, insurance and upkeep. Gross: those are included in rent. If you don't know, the estimate assumes NNN.",
   "Asking rent per sq ft per year ($)": "From the listing. Multiply by sq ft and divide by 12 for monthly rent.",
   "Zoning: is a school already allowed here?": "Call the city zoning office before you visit. Look for spaces already zoned for a school. 'Needs a hearing' (a special permit, variance or rezoning) can take months and may not be approved. Wildflower strongly discourages these spaces.",
   "Estimated costs on top of rent ($ per sq ft per year)": `A percent of asking rent, based on lease type, using the percents on ${tab("school")}. Covers taxes, insurance and shared upkeep.`,
   "Rough monthly cost, year 1 ($)": "Rent, estimated costs on top of rent, and estimated utilities.",
   "Rough cost, % of revenue, year 3": "Wildflower's guideline is 16%.",
   "Asking base rent that fits the guideline ($ per sq ft)": "Base rent only. The estimate adds costs on top of rent, utilities and the yearly increase, so the total is at the 16% guideline in year 3.",
   "Screen result": "Visit, Check first, Above guideline, Not zoned or Skip."
  },
  "options": {
   "cdfi": [
    "Yes",
    "No",
    "Don't know"
   ],
   "leaseType": [
    "NNN",
    "Modified gross",
    "Gross",
    "Don't know"
   ],
   "zoning": [
    "Yes",
    "Needs a hearing",
    "No",
    "Don't know"
   ]
  }
 },
 "visit": {
  "whatFor": "What this is for: For spaces worth visiting: the visit, the building department and licensing office, and renovation costs.",
  "whatToDo": `What to do: Rate the 10 checks during the visit. Then call the building department and licensing office, and get at least two contractor quotes. Spaces marked 'Ready for an offer' go to ${tab("afford")}.`,
  "sunlightNote": "Sunlight loan funds are not released until the space is zoned for your school, confirmed in writing by the city.",
  "checks": [
   {
    "label": "Safe drop-off and pick-up",
    "help": "Parking, a loading zone or a quiet side street."
   },
   {
    "label": "Neighbors are OK for young children",
    "help": "No bar, adult business or heavy industry next door."
   },
   {
    "label": "Accessible ground-floor entrance",
    "help": "Works for wheelchairs and strollers (ADA, the disability access law)."
   },
   {
    "label": "Two ways out of the classroom area",
    "help": "Fire code usually requires two exits."
   },
   {
    "label": "Good natural light",
    "help": ""
   },
   {
    "label": "Bathrooms close to the classroom",
    "help": "Children can go without leaving staff's sight."
   },
   {
    "label": "Heat and air conditioning work",
    "help": "Ask the age of the system (HVAC) and confirm the landlord replaces it if it fails."
   },
   {
    "label": "No leaks, mold, water damage or structural problems",
    "help": ""
   },
   {
    "label": "Built after 1978, or tested for lead paint",
    "help": "Older buildings may also need an asbestos check before renovating."
   },
   {
    "label": "Building open when you need it",
    "help": "Early drop-off, evenings, some weekends."
   }
  ],
  "mustHaveHelp": "Check the space against your must-have list on Prework 2.",
  "buildingCall": "What would our school need to change in this space? Are sprinklers, a fire alarm, extra exits or an accessible bathroom required?",
  "licensingCall": "Can you look at our floor plan before we sign a lease? How many children could we be licensed for? Does our outdoor space or nearby park work?",
  "help": {
   "Do you have zoning in writing?": "Ask the zoning office for a zoning letter. Sunlight needs it before releasing loan funds.",
   "What work does the city require?": "For example: sprinklers, fire alarm, accessible bathroom. Write 'None' if nothing. Count it as a required renovation below.",
   "Has the licensing office said the space can work?": "Send them a floor plan or invite them to visit.",
   "Classroom square feet in this space": `Measure this space or use the floor plan. This is the space you're looking at, not what you need: it's compared with your needs on ${tab("school")} and Prework 2. Children's space only; hallways, bathrooms, closets, kitchens and offices usually don't count.`,
   "Outdoor play square feet at this space": `Measure the outdoor area at this space. Enter 0 if you'll use a nearby park. It's compared with the outdoor space you need on ${tab("school")}.`,
   "Contractor 1: required to get licensed and open ($)": "Work the city or licensing office requires before you can open, such as sprinklers, a fire alarm or a child-size bathroom.",
   "Contractor 1: nice to have ($)": "Work you want but could open without, such as new paint, floors or lighting.",
   "Contractor quotes received": "Sunlight requires at least two quotes for renovation loans. A third is encouraged.",
   "Estimated required renovations ($)": `The average of the contractor quotes you entered, otherwise the estimate from ${tab("reno")}. Before landlord money, which ${tab("afford")} takes off.`,
   "Estimated nice-to-have renovations ($)": `The average of the contractor quotes you entered, otherwise the estimate from ${tab("reno")}. These can often wait or be done in phases.`,
   "Children the space can be licensed for": "Classroom square feet divided by your state's minimum per child (Prework 2).",
   "Children who can play outside at one time": "Outdoor square feet divided by the outdoor minimum per child (Prework 2).",
   "Zoning and licensing": "Go: approvals look good. Not yet: questions open. Stop: won't work.",
   "Result": "Ready for an offer, Not yet or Stop."
  },
  "options": {
   "zoningLetter": [
    "Yes",
    "Asked",
    "No"
   ],
   "check": [
    "Good",
    "Problem",
    "Don't know"
   ],
   "mustHaves": [
    "Yes",
    "Partly",
    "No"
   ],
   "licensingOk": [
    "Yes",
    "No",
    "Not yet"
   ]
  }
 },
 "afford": {
  "whatFor": "What this is for: The landlord's offer for each space, how it compares with Wildflower's 16% guideline every year of the lease, and the numbers to run through your school budget.",
  "whatToDo": `What to do: Enter each landlord's terms in the offer table below. Then pick a space here to see the answer and every year of the lease. Lead with what to ask for under the year-by-year table, or test your own numbers under 'Try your own numbers'. Next: make your offer on ${tab("loi")}.`,
  "help": {
   "Rent offered per sq ft per year, year 1 ($)": `Leave blank to use the asking rent from ${tab("search")}.`,
   "Rent increase each year": "Also called an escalator. 3% means rent goes up 3% every year.",
   "NNN: taxes and insurance per sq ft per year ($)": "From the landlord. Enter 0 if rent includes them.",
   "CAM: shared upkeep per sq ft per year ($)": "Common area maintenance. From the landlord. Enter 0 if rent includes it.",
   "NNN used ($ per sq ft)": `If NNN and CAM are both blank, an estimate based on lease type that covers both. If only one is entered, the blank one is that estimate minus the one entered (never below $0). The percent for each lease type is on ${tab("school")}.`,
   "Free rent in the offer (months)": "Counted from when rent starts. Not extra: free months first cover any months of rent before you open, and what's left comes off year 1.",
   "Months between rent start and opening": "Ideally 0: rent starts when you open. At the least, not before you're licensed.",
   "Personal guarantee required?": "A promise that a person will pay the rent if the school can't. Never agree to this.",
   "Security deposit ($)": "Money the landlord holds and returns at the end.",
   "Landlord money toward renovations ($)": "Tenant improvement (TI) allowance.",
   "Required renovations to the school ($)": `From ${tab("visit")}. The minimum you need to fund to open. Landlord money is applied to required work first.`,
   "All renovations to the school ($)": "Required plus nice to have.",
   "Monthly cost of the space, year 1 ($)": "Rent plus NNN, CAM and utilities.",
   "Cost of the space, % of revenue, year 1": "Wildflower's guideline is 16%.",
   "Cost of the space, % of revenue, year 3": "Year 3 is closer to full enrollment.",
   "Base rent per sq ft that fits the guideline, year 1 ($)": "Base rent only, before NNN, CAM and utilities. With the yearly increase, keeps the space at the 16% guideline in year 3.",
   "Base rent above (below) the guideline rent ($ per sq ft)": "Positive means the rent is above the guideline.",
   "Result": "Go, Not yet, Above guideline or Stop. Run every space you're serious about through your budget."
  },
  "summaryHelp": {
   "Required renovations, after landlord money ($)": "Paid before you open (year 0).",
   "Nice-to-have renovations, after landlord money ($)": "Can often wait or be done in phases.",
   "Rent before opening ($)": "Ideally 0: rent starts when you open. At the least, not before you're licensed.",
   "Cost of the space, year 1 ($)": "Rent, NNN, CAM, utilities and repairs, after free rent.",
   "Cost of the space, year 2 ($)": "",
   "Cost of the space, year 3 ($)": "The full year-by-year table is below.",
   "Cost of the space, % of revenue, year 3": `Wildflower's guideline is 16%, set on ${tab("school")}. Year 3 is usually closer to full enrollment.`,
   "Base rent per sq ft that fits the guideline, year 1 ($)": "Base rent only, before NNN, CAM, utilities and repairs. With your yearly increase, this starting rent keeps the total cost of the space at the guideline in year 3. Compare it with the landlord's year 1 rent."
  },
  "yearHelp": {
   "Revenue": "",
   "Children": "",
   "Tuition revenue ($)": `Children times tuition per child, from ${tab("school")}.`,
   "Other revenue ($)": `Grants or fundraising you can count on, from ${tab("school")}.`,
   "Total revenue ($)": "",
   "Cost of the space": "",
   "Rent ($)": "Base rent, rising by the yearly increase.",
   "Free rent ($)": "Free months left over after covering any rent before opening, taken off year 1 base rent.",
   "NNN: taxes and insurance ($)": "Your share of property taxes and building insurance.",
   "CAM: shared upkeep ($)": "Your share of upkeep for shared spaces.",
   "Utilities ($)": "",
   "Repairs and maintenance ($)": "Repairs inside your space that the school pays for.",
   "Total cost of the space ($)": "Also called occupancy cost.",
   "Renovations before opening": "",
   "Required to get licensed and open ($)": "From the offer above, after landlord money. Paid in year 0, before opening.",
   "Nice to have ($)": "From the offer above, after landlord money. Could wait or be done in phases.",
   "Rent before opening ($)": "Rent (with NNN and CAM) owed before the school opens, after free months are used up.",
   "Total paid before opening ($)": "Renovations plus any early rent.",
   "Bottom line": "",
   "Cost of the space, % of revenue": "Wildflower's guideline is 16%.",
   "Guideline": "",
   "Compared with the guideline": "Over: above the guideline. Tight: within 2 points. OK: under."
  },
  "termHelp": {
   "Rentable sq ft": "The square feet you pay rent on.",
   "Rent per sq ft per year, year 1 ($)": "Multiply by sq ft and divide by 12 for monthly rent.",
   "Rent increase each year": "Escalator.",
   "NNN per sq ft per year, year 1 ($)": "Your share of property taxes and building insurance.",
   "CAM per sq ft per year, year 1 ($)": "Your share of upkeep for shared spaces.",
   "Utilities per year ($)": "",
   "Free rent in the offer (months)": "Counted from when rent starts. Not on top of rent before opening: free months cover those first.",
   "Length of lease (years)": "",
   "Months between rent start and opening": "Ideally 0: rent starts when you open. At the least, not before you're licensed."
  },
  "costsNote": "Costs show as negative numbers in brackets."
 },
 "reno": {
  "whatFor": `What this is for: A rough renovation estimate for spaces where you don't have contractor quotes yet, split into what's required to get licensed and open and what's nice to have. Also where to look for money. Optional. The totals flow to ${tab("visit")} and ${tab("afford")} until you have quotes.`,
  "whatToDo": `What to do: Mark each item Required or Nice to have, then enter how much of it each space needs (square feet or a count). As soon as you have contractor quotes, enter them on ${tab("visit")} instead. Sunlight requires at least two quotes. Before you sign a contractor's contract, have a lawyer review it.`,
  "items": [
   {
    "item": "Paint and flooring",
    "help": "Fresh paint and durable, child-safe floors.",
    "unit": "sq ft",
    "low": 5,
    "high": 12,
    "kind": "Nice to have"
   },
   {
    "item": "New or moved walls",
    "help": "Measured in feet of wall length.",
    "unit": "feet of wall",
    "low": 100,
    "high": 200,
    "kind": "Nice to have"
   },
   {
    "item": "Bathroom with child-size fixtures",
    "help": "A new or fully redone bathroom with small toilets and sinks.",
    "unit": "each",
    "low": 30000,
    "high": 60000,
    "kind": "Required"
   },
   {
    "item": "Classroom sink or kitchenette",
    "help": "",
    "unit": "each",
    "low": 8000,
    "high": 25000,
    "kind": "Required"
   },
   {
    "item": "Fire alarm and sprinklers, if required",
    "help": "Often required when a building becomes a school (change of use).",
    "unit": "sq ft",
    "low": 6,
    "high": 18,
    "kind": "Required"
   },
   {
    "item": "Accessibility: ramp, doors, hardware",
    "help": "Changes so people with disabilities can get in and around (ADA).",
    "unit": "whole job",
    "low": 10000,
    "high": 40000,
    "kind": "Required"
   },
   {
    "item": "Heating, cooling and fresh air (HVAC)",
    "help": "HVAC: heating, ventilation and air conditioning.",
    "unit": "sq ft",
    "low": 8,
    "high": 20,
    "kind": "Required"
   },
   {
    "item": "Electrical, lighting and internet wiring",
    "help": "",
    "unit": "sq ft",
    "low": 6,
    "high": 15,
    "kind": "Nice to have"
   },
   {
    "item": "Outdoor play area: fence and surface",
    "help": "Measured in sq ft of outdoor space.",
    "unit": "sq ft outside",
    "low": 15,
    "high": 40,
    "kind": "Required"
   },
   {
    "item": "Bigger water or sewer line",
    "help": "Sometimes needed when adding toilets or sprinklers.",
    "unit": "whole job",
    "low": 15000,
    "high": 50000,
    "kind": "Required"
   },
   {
    "item": "Other: signs, anything the contractor flags",
    "help": "",
    "unit": "whole job",
    "low": 3000,
    "high": 10000,
    "kind": "Nice to have"
   }
  ],
  "help": {
   "Construction, low estimate": "Also called hard cost.",
   "Construction, high estimate": "",
   "Construction, planning number": "Halfway between low and high.",
   "Architect, permits and fees": "Also called soft costs, as a % of construction.",
   "Extra for surprises": "Contingency. Early estimates almost always come in low; keep at least 20% until you have bids.",
   "Estimated renovation cost, total": `Before any landlord money. ${Tab("afford")} subtracts that.`,
   "Required to get licensed and open (goes to Visit and check)": "Items marked Required, plus their share of fees and extra for surprises.",
   "Nice to have (goes to Visit and check)": "Everything else. Can often wait or be done in phases."
  },
  "funding": [
   {
    "source": "Landlord money toward renovations",
    "help": "Tenant improvement allowance. Ask for it in your letter of intent; usually repaid through rent."
   },
   {
    "source": "Free or lower rent at the start",
    "help": "Ask for it in your letter of intent. Frees up cash in year 1."
   },
   {
    "source": "Sunlight Loan Fund",
    "help": "Wildflower's affiliated mission lender (a CDFI). Talk to Wildflower facilities support early. Loan funds are not released until the space is zoned for your school, confirmed in writing by the city. Sunlight requires at least two contractor quotes for renovation loans."
   },
   {
    "source": "Other CDFIs and community banks",
    "help": "CDFIs are mission lenders, often focused on low-income areas."
   },
   {
    "source": "State and local grants",
    "help": "Childcare facility grants and city or county community development grants."
   },
   {
    "source": "Foundations and national funders",
    "help": "For example VELA, Getting Smart, Drexel Fund and community foundations. Fit depends on school type and stage."
   },
   {
    "source": "Partners",
    "help": "Churches, housing developers and employers sometimes offer low rent or pay for renovations."
   },
   {
    "source": "Prepaid tuition, deposits and family help",
    "help": "Be clear about refunds. Check permits and insurance before volunteer work."
   }
  ],
  "fundingNote": "Source: Wildflower Facilities Lessons Learned. Add local sources.",
  "fundingStatus": [
   "Not started",
   "Looking into it",
   "Applied",
   "Got it",
   "No",
   "N/A"
  ]
 },
 "loi": {
  "whatFor": `What this is for: Turns your numbers into a letter of intent (LOI) for the space you picked on ${tab("afford")}, and tracks the landlord's responses.`,
  "whatToDo": `What to do: Copy 'Your offer' into the sample LOI. Send the draft to Wildflower facilities support before the landlord. Record each round in the tracker. Next: check the lease against the checklist on ${tab("lease")}.`,
  "sampleLoiUrl": "https://docs.google.com/document/d/1BDFqbTM0-izh-_fSYImrxy1kEaQK-1he81X2mQoh2cQ/edit",
  "involveNote": "Involve Wildflower facilities support in your landlord negotiations. Send them your draft LOI before the landlord.",
  "lawyerNote": "A letter of intent is mostly non-binding, but some clauses can bind you: exclusivity, confidentiality and a deposit. Have a lawyer read it before you sign, and say in the letter which parts are binding.",
  "brochureNote": "Send it to the landlord with your LOI. Get the latest version from Wildflower facilities support.",
  "terms": [
   {
    "term": "Rentable sq ft",
    "offer": "",
    "source": `From ${tab("search")}.`,
    "section": "1. Premises"
   },
   {
    "term": "Rent starts",
    "offer": "When the school opens",
    "source": "The most important ask. Ideally rent starts when you open; at the least, not before you're licensed. Never at signing.",
    "section": "2. Term"
   },
   {
    "term": "Free rent (months)",
    "offer": "",
    "source": `Whatever the landlord offered on ${tab("afford")}. With rent starting when you open, it all comes after you open. It's counted from rent start, not added on top.`,
    "section": "3. Rent Abatement"
   },
   {
    "term": "Base rent ($ per sq ft per year)",
    "offer": "",
    "source": `Full rent: the lower of the landlord's rent and the guideline rent by year 3, from ${tab("afford")}.`,
    "section": "3. Rent"
   },
   {
    "term": "Yearly increase",
    "offer": "",
    "source": "Fixed, 3% or less. No increases tied to inflation or market rent.",
    "section": "3. Rent"
   },
   {
    "term": "Year 1 rent (ramp)",
    "offer": "",
    "source": "",
    "section": "3. Rent"
   },
   {
    "term": "Year 2 rent (ramp)",
    "offer": "",
    "source": "",
    "section": "3. Rent"
   },
   {
    "term": "Early access",
    "offer": "[60] days before opening, no rent",
    "source": "Time to set up and pass inspections.",
    "section": "2. Early Access"
   },
   {
    "term": "Lease length (years)",
    "offer": "",
    "source": "Long enough to recover your renovation costs, plus renewal options.",
    "section": "2. Term"
   },
   {
    "term": "Renewal options",
    "offer": "Two 5-year options at a fixed or capped increase",
    "source": "Protects you from a big rent jump later.",
    "section": "2. Renewal"
   },
   {
    "term": "Landlord money for renovations ($)",
    "offer": "",
    "source": `At least your required renovations from ${tab("visit")}, so you aren't paying for the work you need to open.`,
    "section": "4. Tenant Improvement Allowance"
   },
   {
    "term": "Same, per sq ft ($)",
    "offer": "",
    "source": "The LOI asks for it per sq ft.",
    "section": "4. Tenant Improvement Allowance"
   },
   {
    "term": "Landlord's work",
    "offer": "",
    "source": "Code work the city requires for school use. The landlord pays.",
    "section": "4. Landlord's Work"
   },
   {
    "term": "NNN and CAM",
    "offer": "Landlord states its estimate and gives 2 years of actuals; controllable CAM increases capped at 5%",
    "source": "",
    "section": "3. Operating Expenses"
   },
   {
    "term": "Security deposit ($)",
    "offer": "",
    "source": "About one month of base rent. No more than two.",
    "section": "6. Security Deposit"
   },
   {
    "term": "Personal guarantee",
    "offer": "None",
    "source": "Never agree to one.",
    "section": "6. Guaranty"
   },
   {
    "term": "Zoning and licensing contingency",
    "offer": "Yes, with zoning confirmed in writing by the city",
    "source": "Sunlight loan funds aren't released until zoning is confirmed in writing.",
    "section": "5. Contingency"
   },
   {
    "term": "Exclusivity and LOI expiration",
    "offer": "30 days and 60 days",
    "source": "Keeps the landlord from shopping the space while you finish the lease.",
    "section": "8. Other"
   }
  ],
  "framing": [
   "Landlords care about risk and steady income. A new school looks risky: no rent history, an unfamiliar use, and changes to the space. Answer each of those directly.",
   "Explain your asks as lowering their risk. Rent that starts when you open and free rent early on make it more likely you pay every month after.",
   "Offer things that cost you little: a longer term, sharing enrollment and budget updates, or a larger deposit instead of a guarantee.",
   "Be clear and firm on the few things that matter. After you send your offer, wait for their counter rather than lowering your own asks."
  ],
  "credibility": [
   "One-page school summary and photos of Wildflower classrooms",
   "Enrollment, waitlist and interest list",
   "Budget showing the rent fits",
   "Board members and advisors",
   "Wildflower landlord brochure (from Wildflower facilities support)",
   "References (past landlord, partners)",
   "Plan and schedule for renovations and licensing"
  ],
  "tracker": [
   "Rent start",
   "Free rent",
   "Base rent",
   "Yearly increase",
   "Year 1 rent (ramp)",
   "Year 2 rent (ramp)",
   "Early access",
   "Lease length and renewals",
   "Landlord money for renovations",
   "Landlord's work",
   "NNN and CAM estimate",
   "Security deposit",
   "Personal guarantee",
   "Zoning and licensing contingency"
  ],
  "credibilityStatus": [
   "Yes",
   "No",
   "Working on it"
  ]
 },
 "lease": {
  "whatFor": "What this is for: What a good letter of intent and lease should say for a Wildflower school.",
  "whatToDo": "What to do: Go down the list with your letter of intent or lease and mark each item. Settle deal-breakers in the letter of intent; they are much harder to fix later. Share with Wildflower facilities support before you send it.",
  "lawyerNote": "Have a lawyer review the lease before you sign. The same goes for a church use agreement, a sublease or a license agreement: these need a lawyer too. Sign in the school's legal name (the nonprofit or company), never your own, once your board approves it.",
  "items": [
   {
    "n": 1,
    "term": "Personal guarantee",
    "means": "A promise that a person (a founder or board member) will pay the rent if the school can't.",
    "why": "It puts someone's own money and credit at risk. Wildflower does not provide lease guarantees.",
    "ask": "No personal guarantee. Offer a bigger deposit or a few months of prepaid rent instead.",
    "priority": "Deal-breaker"
   },
   {
    "n": 2,
    "term": "Landlord's building work",
    "means": "Base building: the roof, structure and main systems (heating, plumbing, electrical) that belong to the building.",
    "why": "Money the school spends on the landlord's building is very hard to get back if the school leaves.",
    "ask": "Landlord pays for and guarantees the roof, structure and main systems. The school pays only for its own interior work.",
    "priority": "Deal-breaker"
   },
   {
    "n": 3,
    "term": "Way out if approvals fail",
    "means": "A contingency: the right to cancel if something you need doesn't happen.",
    "why": "Without it, the school can be stuck paying rent on a space it can't use.",
    "ask": "Right to cancel and get the deposit back if zoning, permits or the license don't come through by a set date.",
    "priority": "Deal-breaker"
   },
   {
    "n": 4,
    "term": "Promises outside the lease",
    "means": "Most leases say the written lease is the whole deal (an integration clause).",
    "why": "Emails, verbal promises and informal loans may not count.",
    "ask": "Write every promise (landlord work, loans, rent breaks) into the lease or a separate signed agreement.",
    "priority": "Deal-breaker"
   },
   {
    "n": 5,
    "term": "Late payment and default",
    "means": "Default: breaking a lease term, which can let the landlord end the lease. Cure period: time to fix it.",
    "why": "Some leases let the landlord end the lease after a few late payments, even if paid later.",
    "ask": "Written notice and time to fix it first (at least 10 days for rent, 30 for other issues). No ending the lease over late payments that were made up.",
    "priority": "Deal-breaker"
   },
   {
    "n": 6,
    "term": "When rent starts",
    "means": "Rent commencement: the date rent payments begin. Can be different from signing or move-in.",
    "why": "Rent that starts at signing can mean months of rent before any tuition comes in.",
    "ask": "Rent starts when the school opens. At the least, not before the school is licensed. Never at signing.",
    "priority": "Must negotiate"
   },
   {
    "n": 7,
    "term": "Rent and yearly increases",
    "means": "The escalator is the yearly increase, often 3%.",
    "why": "As a guideline, the total cost of the space should stay around 16% of revenue every year. Run it through your budget.",
    "ask": `Base rent at or below the guideline rent on ${tab("afford")}, or a level your budget can carry. Fixed increases of 3% or less; no open-ended increases tied to inflation or market.`,
    "priority": "Must negotiate"
   },
   {
    "n": 8,
    "term": "Extra charges",
    "means": "Pass-throughs, also called NNN or CAM charges: your share of property taxes, insurance and shared upkeep.",
    "why": "These can grow faster than rent and are hard to predict.",
    "ask": "A clear list of what's included, a cap on how fast they can rise, no charges for the landlord's major repairs or loans, and the right to see the bills.",
    "priority": "Must negotiate"
   },
   {
    "n": 9,
    "term": "Condition, repairs and move-out",
    "means": "Delivery condition: the state the space is in when you get the keys.",
    "why": "Unclear repair duties lead to disputes and surprise bills.",
    "ask": "Building systems working and up to code at handover, with a warranty (12 months is common). Landlord handles roof, structure and main systems; school handles its own space. No duty to remove school improvements at move-out.",
    "priority": "Must negotiate"
   },
   {
    "n": 10,
    "term": "Landlord money toward renovations",
    "means": "Tenant improvement (TI) allowance.",
    "why": "Renovations are often the school's biggest upfront cost.",
    "ask": "Enough to make the space licensable, with a clear timeline for when the money is paid.",
    "priority": "Must negotiate"
   },
   {
    "n": 11,
    "term": "Landlord approvals",
    "means": "Many changes need the landlord's consent (OK).",
    "why": "Some leases treat no answer as a no, which can stall renovations or signs.",
    "ask": "Landlord can't unreasonably refuse or delay. No answer within a set time counts as yes.",
    "priority": "Must negotiate"
   },
   {
    "n": 12,
    "term": "Renewal",
    "means": "A renewal option is your right to extend the lease.",
    "why": "After investing in a space, the school is exposed to a big rent jump at renewal.",
    "ask": "One or more renewal options at a fixed or capped rent.",
    "priority": "Must negotiate"
   },
   {
    "n": 13,
    "term": "Leaving early",
    "means": "An early termination right lets you end the lease before it's over, usually for a fee.",
    "why": "Enrollment can fall short, or the school can outgrow the space.",
    "ask": "Right to leave early for a set fee (for example, unrepaid landlord renovation money plus a few months of rent).",
    "priority": "Must negotiate"
   },
   {
    "n": 14,
    "term": "Use, hours and outdoor space",
    "means": "The use clause says what you're allowed to do in the space.",
    "why": "A narrow use clause or limited hours can block what the school needs.",
    "ask": "Use covers a school, childcare, family events and outdoor play. Access for early drop-off, evenings and some weekends. Only the school uses the outdoor area during school hours.",
    "priority": "Must negotiate"
   },
   {
    "n": 15,
    "term": "Transferring or subletting",
    "means": "Assignment: handing the lease to another entity. Sublease: renting your space to someone else, or renting from a tenant instead of the owner.",
    "why": "The school needs to keep the lease if it restructures. In a sublease, your right to stay depends on the main lease.",
    "ask": "Right to transfer to a related or successor school without the landlord's OK. If subleasing: a copy of the main lease, the owner's written OK, and protection if your landlord defaults.",
    "priority": "Must negotiate"
   },
   {
    "n": 16,
    "term": "Other helpful terms",
    "means": "",
    "why": "Worth asking for when the landlord has room to give.",
    "ask": "Free rent after opening, first right to nearby space, right of first refusal or option to buy, signs at no cost.",
    "priority": "Nice to have"
   }
  ],
  "status": [
   "OK",
   "Problem",
   "Not in the draft",
   "N/A"
  ]
 },
 "after": {
  "whatFor": "What this is for: Key dates and numbers once the lease is signed, so nothing gets missed.",
  "whatToDo": "What to do: Fill this in from your signed lease. Missing a renewal notice date can cost you the right to renew. Below: licensing details to work through before you open, and a ready-to-open checklist.",
  "fields": [
   {
    "label": "Landlord",
    "help": ""
   },
   {
    "label": "Landlord's address for notices",
    "help": "Official notices usually must go to this address, in the way the lease says (for example, certified mail)."
   },
   {
    "label": "Lease signed",
    "help": ""
   },
   {
    "label": "Lease start date",
    "help": "Commencement date: when the lease officially begins. May be different from when rent starts."
   },
   {
    "label": "Rent start date",
    "help": "Rent commencement: the first day rent is owed."
   },
   {
    "label": "Length of lease (years)",
    "help": ""
   },
   {
    "label": "Lease end",
    "help": "Calculated. Check it against the lease."
   },
   {
    "label": "Renewal options",
    "help": "Your right to extend, for example two 5-year options."
   },
   {
    "label": "Months before lease end to give renewal notice",
    "help": "The lease says how far ahead you must tell the landlord you're renewing."
   },
   {
    "label": "Renewal notice deadline",
    "help": "Send your notice before this date."
   },
   {
    "label": "Days until the renewal deadline",
    "help": "Red when under a year. Start renewal talks well ahead."
   },
   {
    "label": "Current rent per year ($)",
    "help": ""
   },
   {
    "label": "Next rent increase date",
    "help": ""
   },
   {
    "label": "Right to leave early, and notice needed",
    "help": "Early termination right, if your lease has one."
   },
   {
    "label": "Yearly extra-charges statement due",
    "help": "Pass-through reconciliation: the landlord's yearly true-up of taxes, insurance and upkeep. Check it before the deadline to question it."
   },
   {
    "label": "Insurance certificate renewal date",
    "help": "Proof of insurance the landlord requires each year."
   },
   {
    "label": "Security deposit held ($)",
    "help": "Money the landlord holds and should return at the end."
   },
   {
    "label": "Any guarantee in place? Who?",
    "help": "Note who signed and how they get released."
   },
   {
    "label": "Total cost of the space, % of revenue this year",
    "help": `From your current budget. The 16% guideline is on ${tab("school")}.`
   }
  ],
  "licensing": [
   {
    "topic": "Paperwork",
    "question": ""
   },
   {
    "topic": "School",
    "question": "What paperwork do school leaders need to create or compile for the licensing agency?"
   },
   {
    "topic": "Inspectors",
    "question": "What paperwork will inspectors need to sign?"
   },
   {
    "topic": "Families",
    "question": "What paperwork will parents need to provide for required student files? For example, immunization forms and emergency contacts."
   },
   {
    "topic": "Staff",
    "question": "What paperwork will staff need to provide for required staff files?"
   },
   {
    "topic": "Background checks",
    "question": "What kinds of background checks are required? What is the process for getting them?"
   },
   {
    "topic": "Inspections and timeline",
    "question": ""
   },
   {
    "topic": "Inspections",
    "question": "What types of inspections are required to receive your license? For example fire, lead and electrical. Count any work they require as a required renovation."
   },
   {
    "topic": "Timeline",
    "question": "What is the timeline for collecting, creating and submitting required documents and forms?"
   },
   {
    "topic": "What goes where",
    "question": "What needs to be done with the paperwork and inspection forms? Which documents go to your licensor for review, and which are kept at the school?"
   }
  ],
  "licensingSource": "Source: Wildflower Key Licensing Questions.",
  "checklistIntro": "Walk the space with this list in the weeks before opening. Mark each item Yes, No or N/A, and give anything still open an owner.",
  "checklist": [
   {
    "item": "Approvals and paperwork",
    "header": true
   },
   {
    "item": "Certificate of occupancy received",
    "header": false
   },
   {
    "item": "Fire inspection passed and the report on file",
    "header": false
   },
   {
    "item": "License issued and posted where families can see it",
    "header": false
   },
   {
    "item": "Background studies cleared for every staff member",
    "header": false
   },
   {
    "item": "A record for every child: health and immunization forms, emergency contacts, people allowed to pick up",
    "header": false
   },
   {
    "item": "Proof of insurance sent to the landlord",
    "header": false
   },
   {
    "item": "Utilities and internet set up in the school's name",
    "header": false
   },
   {
    "item": "Safety",
    "header": true
   },
   {
    "item": "Exits marked, lit and clear, and doors open easily from inside",
    "header": false
   },
   {
    "item": "Evacuation and emergency plans posted in each room",
    "header": false
   },
   {
    "item": "Smoke and carbon monoxide detectors and fire extinguishers checked",
    "header": false
   },
   {
    "item": "First aid kit stocked; allergy and medication plans in place",
    "header": false
   },
   {
    "item": "Outlets covered, cords out of reach, tall furniture anchored to the wall",
    "header": false
   },
   {
    "item": "Window blinds without loose cords; windows not broken",
    "header": false
   },
   {
    "item": "Cleaning supplies, medicines and adults' bags stored out of children's reach",
    "header": false
   },
   {
    "item": "Staff trained on emergency procedures; first fire drill scheduled",
    "header": false
   },
   {
    "item": "Building",
    "header": true
   },
   {
    "item": "Heat and air conditioning working and comfortable in every room",
    "header": false
   },
   {
    "item": "Toilets and sinks working; hot water at children's sinks not too hot",
    "header": false
   },
   {
    "item": "Lights working throughout",
    "header": false
   },
   {
    "item": "Locks and keys working; a list of who has keys",
    "header": false
   },
   {
    "item": "Outdoor area checked: fence and gates closed securely, surface safe, no hazards",
    "header": false
   },
   {
    "item": "Landlord's contact for repairs and emergencies posted for staff",
    "header": false
   },
   {
    "item": "Classroom and daily operations",
    "header": true
   },
   {
    "item": "Furniture, shelves and Montessori materials set up",
    "header": false
   },
   {
    "item": "Cubbies and coat hooks labeled",
    "header": false
   },
   {
    "item": "Drop-off and pick-up plan tested and shared with families",
    "header": false
   },
   {
    "item": "Visitor sign-in and a way to know who is in the building",
    "header": false
   },
   {
    "item": "Phone and internet working in the classroom and office",
    "header": false
   },
   {
    "item": "Trash, recycling and cleaning schedule set up",
    "header": false
   }
  ],
  "checklistStatus": [
   "Yes",
   "No",
   "N/A"
  ]
 }
} as const;
