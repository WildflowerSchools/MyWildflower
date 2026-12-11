WildflowerOS
Complete Technical Specification
Version 2.1 — Unified Specification
December 2025
Wildflower Schools
Classroom and Administrative Operations Platform for Teacher-Led Montessori Microschools
________________


Table of Contents
Part 1: Vision & Strategy
Part 2: User Workflows & Feature Requirements
Part 3: Technical Specification
Part 4: Additional Considerations
________________


PART 1: VISION & STRATEGY
Executive Summary
WildflowerOS is an integrated operations platform designed specifically for Wildflower's network of teacher-led Montessori microschools. It consolidates all the major functions of the microschool: enrollment, billing, classroom management, communication, finance, and knowledge management into a single system that honors teacher autonomy while reducing administrative burden. By replacing fragmented tools with purpose-built software, WildflowerOS enables teacher-leaders to focus on what matters most: nurturing children's growth and building strong school communities.
The Problem:
Teacher-leaders must handle the administrative complexity of a much larger organization while running an intentionally small school
The biggest challenges teacher leaders face in the software they use are:
* Too much complexity - tools like QuickBooks and Slack are designed to solve much more complex problems than Wildflower schools face, so they are overbuilt and overwhelming for our needs
* Too much context switching, data re-entry, etc. - between Transparent Classroom, bill.com, QuickBooks, and Gusto; between list-serves and Bloomfire; between Google Workspace and everything else
* TLs are mostly excited about teaching and many have less experience and enthusiasm for administrative tasks, yet if they don’t take responsibility for those tasks, they miss out on opportunities to take advantage of their autonomy and make their school reflect their vision and the needs of their families/children/communities
The Wildflower Context
School Model
* Deep commitment to Wildflower’s nine principles, including authentic Montessori, equity, and community embeddedness
* Teacher-led: schools co-led by 1-4 Montessori-trained educators called Teacher Leaders who own all decisions: curriculum, enrollment, tuition, staffing, facilities
* Affordability: at least a third of families who can pay little to no tuition, no more than ⅓ of families can afford to pay full private school tuition
Network Structure
* 80+ schools across 20+ states, DC, and Puerto Rico
* Mix of ages - youngest schools serve 0-3 year olds, oldest are high school. Most schools serve one three-year age band, many serve two adjacent bands, and a few serve three adjacent bands (like 3-12 year olds)
* Mix of independent non-profits and charters
* Most schools are legally separate from each other and from Wildflower, though there are some counterexamples, such as the relationships between schools in a charter
* Growth trajectory: 200 schools by 2030, 500 by 2035, 3,000 by 2045
Design Principles
1. Reduce the complexity associated with managing multiple overlapping systems to simplify context-switching for TLs - this can be done by integrating functionality into a single system to decommission other systems or by building strong syncs and API usage across systems to make use of best in class capabilities
2. Solve Simple Problems Simply: Common tasks should be effortless; complexity should be optional
3. Tablet-First Design: Design for the device that teacher-leaders actually use most
4. Respect Autonomy, Reduce Burden: Support school independence while eliminating repetitive work
Scope & Boundaries
School Types
WildflowerOS serves two types of schools with somewhat different needs/situations:
Independent Non-Profit Schools: Full platform access including all financial features (billing, payments, expenses, budgets, QuickBooks export).
Charter Schools: Platform access excluding financial features. Charter schools operate using public funding with different accounting requirements and typically use state-mandated financial systems.
Child Ages
We will initially focus on children ages 3-12 years old - in the Montessori “primary”, “lower elementary”, and “upper elementary” levels. Infant-Toddlers (0-3 year olds) and Secondary (grades 7-12) will be addressed later.




Context
	Version 1 Features
	Features fo v2+
	Products
	Integrations
	Key Screens
	TLs
	Staff
	Families/Parents
	School Board
	Foundation Staff
	Enrollment process 
	Enrollment forecasting
Capture leads / manage inquiries
Schedule informational calls
Schedule school visits
Schedule interviews
Make admit/deny/waitlist decisions
Set tuition / financial aid
Set 
Communicate with families
Send contracts and ensure completion
Assign children to classrooms
Annual re-enrollment process
	

	Transparent Classroom
Brightwheet
	* Get inquiry directly from school’s website
	View confirmed and projected enrollments by classroom and age level vs. capacity
Inquiry list view (table with filters), Individual inquiry detail view, Quick actions (send template email, change status, add note)
Application list view, Application detail view, Document checklist view, Application status page
Waitlist view (sortable, draggable list), Waitlist family detail view
Lottery setup wizard, Lottery results view, Notification preview/send
Enrollment list view (filterable table), Enrollment detail/edit form, Document checklist and upload
Re-enrollment wizard (bulk operation), Re-enrollment dashboard, Bulk email to families, Re-enrollment tracking report
Customizations - with sensible defaults (inquiry form, template letters, set of required document lists, set of required forms, content of required forms via form builder)


	

	Fillout inquiry form via school website


Select time slots for calls/visits/interviews


Complete/view/edit application


Application process - with status, open issues, next steps


Complete/view/edit financial disclosure form


Enrollment process - with status, checklist, open issues, next steps, form completion, document uploads


Messaging with school


Document signature interface (contract)


Payment setup wizard




	

	

	Setting Tuition, Billing & Collections
	Establish tuition plans and payment schedules
Issuing invoices
Process payments (including ACH/check/card and autopay)
Prepare and submit paperwork to collect government childcare subsidies


	

	QuickBooks
Bill
Transparent Classroom?
	

	* Billing plan library, Create/edit billing plan form, Fee setup, Discount rules setup
* Enrollment billing setup, Billing preview/calculator
* Family payment status view, Invoice list/detail view, Create/edit invoice form, Bulk reminder tool
* Payment list/detail view, Manual payment entry form, Failed payments dashboard
* Family billing settings (autopay toggle), Autopay management dashboard
* Family billing dashboard, Invoice list, Invoice detail view
* Payment interface, Payment method management, Autopay setup, Payment method list, Add/edit payment method form (PCI-compliant)


	

	

	

	

	Financial Operations
	Enter and classify revenue (tuition, subsidies, fees, donations) and expenses
Pay invoices
Process reimbursements
Create and track budget and cash position
Project financials over several years; handle multiple scenarios for key drivers
Prepare for audit
	Charter-specific revenue types (e.g., Title, state per pupil)
Integrations with non-QBO financial management systems to support charters
	QuickBooks
Bill


	

	* Financial dashboard (charts and key metrics), Cash flow forecast view
* Budget vs actual report (covering financials and key drivers)
* Export tools (to PDF/Excel/QuickBooks)
* Collections dashboard (overdue families), Family account detail view
* Payment plan setup wizard, Communication log


	

	

	

	

	Classroom Management
	Review and modify class roster (in version 1, each child is only in one class at a time; in version 2, add support for middle school and high school models with multiple classes)
Create and manage subgroups
Take attendance (simple)
Take, upload, and tag photos
Track presentations
Track student work choices
Conduct observations
Assemble work portfolios
Support evaluations related to learning and behavior
Create IEP/504 plans
Track IEP/504 plan implementation
Administer 3rd party assessments
Complete conference forms
	Log child activities (diaper, meal, snack, nap)
Auto-recognition attendance
	Transparent Classroom
Brightwheel
	

	* Daily attendance view, Attendance history view, Attendance reports
* Quick log interface (child selector + lesson selector + notes), Child’s presentation history
* Work cycle logging (bulk entry), Child work choice history, Work choice patterns report
* Observation editor, Child observation history, Observation templates
* Photo capture interface, Photo gallery, Photo detail/edit view, Child portfolio view
* Classroom dashboard, Roster management, Classroom notes/journal
* Curriculum library, Lesson detail view, Weekly lesson planning view, Child-specific lesson suggestions
* Child progress dashboard, Classroom progress overview, Progress report generator, Progress reports library
* Child dashboard (recent activity, observations, photos)
* Observation/photo detail with comment capability, Messaging with teacher


	

	

	

	

	Integrated Communications
	TL to TL messaging
Staff to staff
All staff
Staff to family, classroom, or whole school messaging
Create and send newsletters
Customize notifications (and support full two way sync with SMS)
(All messaging must support photo sharing)


	

	Slack
Email
Text
? Transparent Classroom ?
? Brightwheel ?
	

	* Co-TL message thread, Search interface
* Staff channels list, Channel message thread, Compose message (with @ mentions)
* Family message thread, Conversation list, Compose message interface
* Group definer, Compose announcement (with audience selector), Announcement history, Read receipt view
* Channel list (all channels), Channel settings/management, Create channel wizard
* Family message list
* Inbox (messages and announcements), Notification preferences


	

	

	

	

	Events & Coordination
	Set, publish, and modify school calendar
Send out sign-up sheets to designated groups - to support sign-ups for tasks and time slots
Track RSVP
Support parent-teacher conferences


	

	Google Calendar
Sign-up Genius
Transparent Classroom
Brightwheel
	

	* Calendar view (month/week/day), Create/edit/delete event form, Calendar settings
* Event creation form (with RSVP toggle), Event detail with RSVP list, RSVP tracking dashboard
* Sign-up sheet creation wizard, Slot management, Sign-up tracking view
* Conference scheduler setup, My conference schedule view, Conference notes form
* My RSVPs list
* Sign-up sheet list, Sign-up sheet detail (slot selection), My sign-ups dashboard


	

	

	

	

	Staff Roles & Responsibilities
	Define roles and responsibilities - circles, roles, purposes, domains, accountabilities, checklists
Assign roles (admin and classroom)
Support activity entry by role
Set, publish, and modify staff schedules
	Staff timecards
Staff payroll
	TalkSpirit
Google Sheets
	

	* Role list review, Role create/edit form
* Role division dashboard (visual representation of split)
* Curriculum area assignment editor, Operational responsibility assignment editor
* Child assignment to primary teacher
* Filtered views throughout app based on role assignments
* Role check lists based on day/week/month, Task delegation interface


	

	

	

	

	Tasks, Reminders & Project Management
	Create, assign, and cross off Individual and group tasks
Send automated reminders
	

	Brightwheet
Todoist
Monday.com
Google Tasks
	

	* Task list view (filterable), Create task form, Task detail/edit view
* Shared task board, Task assignment interface
* Notification center, Notification settings


	

	

	

	

	Governance
	Set board structure and roles
Set, publish, and edit board roster including individual information, role assignments, terms of service
Schedule board meetings
Set board agenda
Manage meeting attendance, resolutions, and minutes
Share information
	

	

	

	

	

	

	

	

	Compliance & Safety
	Report Incidents




	Log staff credentials
View and manage staff ratios
	

	

	

	

	

	

	

	

Other areas for version 2 and beyond: annual giving, food program


All forms need to be able to be customized at the school level, and the school needs to be able to make changes to them in the future and save new versions without destroying old versions.
________________


PART 2: USER WORKFLOWS & FEATURE REQUIREMENTS
User Roles
Teacher-Leaders (TLs)
* Co-lead the school (typically 2 TLs per school)
* Full administrative and operational control
* Classroom teaching responsibilities
* Financial management (independent schools)
* Family communication
Staff
* Assistant teachers, aides
* Classroom responsibilities
* Limited administrative access
* Family communication (depending on role)
Families (Parents/Guardians)
* View their children's information
* Communicate with teachers (including via message system and SMS)
* Submit information
* Make payments (independent schools)
* Participate in school community
Board Members
* Financial oversight
* Read-only access to most systems
* No PII access for children/families
* Can serve on multiple school boards
Central Foundation Staff
* Network-level analytics
* Support role
* Permission-based access: full school data or summarized data only




This section describes what each type of user needs to be able to do in WildflowerOS, organized by context and user role.


-----


## 1. ENROLLMENT CONTEXT


### Teacher-Leader Workflows


#### Managing Inquiries


**As a TL, I need to:**


- Receive inquiry forms from prospective families through school website
- See all pending inquiries in a list (family name, child name and age, parent/guardian names and contact info, inquiry date, race/ethnicity, family income or capacity to pay)
- Add notes to an inquiry (e.g., “spoke on phone, sending tour invite”)
- Change inquiry status: new → contacted → tour scheduled → application sent → enrolled/declined
- Send emails using templates (tour invitation, application link, waitlist notification)
- Archive old inquiries
- Search/filter inquiries by status, date, child age


**Key screens:**


- Inquiry list view (table with filters)
- Individual inquiry detail view
- Quick actions: send template email, change status, add note


#### Managing Applications


**As a TL, I need to:**


- See all submitted applications in a list
- Review application details (family info, child info, special needs, references)
- Determine tuition level for family
- Mark application as complete/incomplete
- Request additional documents via email
- Add internal notes about the application
- Change application status: received → under review → accepted → enrolled OR waitlisted OR declined
- Send acceptance/waitlist/decline emails using templates


**Key screens:**


- Application list view
- Application detail view (all family and child information)
- Document checklist view


#### Managing Waitlist


**As a TL, I need to:**


- See all waitlisted families in priority order
- Manually adjust waitlist priority (drag and drop)
- Add notes explaining waitlist priority decisions
- Set waitlist position number
- When a spot opens: send offer to next family on waitlist
- Track waitlist offer responses (accepted/declined/no response)
- Remove families from waitlist


**Key screens:**


- Waitlist view (sortable, draggable list)
- Waitlist family detail view


#### Running Lottery


**As a TL, I need to:**


- Define lottery parameters (number of spots, priority categories)
- Add applications to lottery pool
- Run randomized lottery with audit trail
- See lottery results
- Send notifications to all lottery participants
- Move winning families to enrollment process


**Key screens:**


- Lottery setup wizard
- Lottery results view
- Notification preview/send


#### Managing Enrollments


**As a TL, I need to:**


- See list of all enrolled children (current and future)
- Filter by enrollment status: enrolled, graduated, withdrawn, future
- Create new enrollment manually (when accepting an application)
- Set enrollment start date and end date
- Assign child to a classroom
- Set billing plan for this enrollment
- Track enrollment documents (emergency contacts, medical forms, photo release, etc.)
- Mark documents as received/pending
- Send reminders for missing documents
- Withdraw a child (set end date, mark as withdrawn)
- Re-enroll a child for next year


**Key screens:**


- Enrollment list view (filterable table)
- Enrollment detail/edit form
- Document checklist and upload
- Re-enrollment wizard (bulk operation for returning families)


#### Re-enrollment Process


**As a TL, I need to:**


- In winter/spring, initiate re-enrollment for next school year
- Send re-enrollment invitations to current families
- Set re-enrollment deadline
- Track which families have confirmed/declined and get signed re-enrollment contract, collect deposits
- Send reminders to families who haven’t responded
- Adjust overall tuition plan for next year and tuition plan for individual families
- See report of re-enrollment status (confirmed/pending/declined)


**Key screens:**


- Re-enrollment dashboard
- Bulk email to families
- Re-enrollment tracking report


### Family Workflows


#### Submitting Inquiry


**As a family, I need to:**


- Fill out inquiry form on school website (embedded or linked)
- Provide: parent names, contact info, child name, child birthdate, simple demographics, brief message
- Submit form
- Receive confirmation email


**Key screens:**


- Public inquiry form (embedded on school website)


#### Submitting Application


**As a family, I need to:**


- Receive application link from school
- Fill out detailed application form:
  - Parent/guardian information (multiple guardians)
  - Child information (birthdate, special needs, previous education)
  - Family information (languages spoken, cultural background)
  - At discretion of school, references
  - At discretion of school, essay questions (why Wildflower/Montessori)
- Upload required documents (birth certificate, immunization records) - customizable by the school
- Pay application fee (if required)
- Submit application
- Receive confirmation
- Check application status


**Key screens:**


- Application form (multi-step wizard)
- Document upload interface
- Application status page


#### After Acceptance


**As a family, I need to:**


- Receive acceptance notification
- Review and sign enrollment agreement
- Complete enrollment paperwork online:
  - Emergency contacts
  - Medical information
  - Authorized pickup persons
  - Photo/media release
  - Handbook acknowledgment
- Upload required documents
- Set up payment method
- Pay deposit if required by school
- Confirm enrollment
- Receive welcome email with next steps


**Key screens:**


- Enrollment packet (checklist of forms)
- Document signature interface
- Payment setup wizard


-----


## 2. BILLING CONTEXT


### Teacher-Leader Workflows


#### Setting Up Billing


**As a TL, I need to:**


- Create billing plans/tuition structures:
  - Full-time monthly tuition: $X/month, 10 months
  - Full-time annual tuition: $Y/year, payment schedule options
  - Part-time options with different rates
  - Create sliding scale 
- Define payment schedules:
  - Monthly (1st of month, 15th of month, etc.)
  - Quarterly
  - Semi-annual
  - Annual
- Set up fees:
  - Registration fee (one-time)
  - Materials fee (annual)
  - Field trip fees (one-time)
- Create sibling discounts
- Create scholarship/tuition assistance plans
- Set late payment policies (grace period, late fees)


**Key screens:**


- Billing plan library (list of all active plans)
- Create/edit billing plan form
- Fee setup
- Discount rules setup


#### Assigning Billing to Enrollments


**As a TL, I need to:**


- When enrolling a child, select their billing plan
- Customize payment schedule for this family (if needed)
- Apply discounts (sibling, scholarship, etc.)
- Set first payment due date
- Preview what this family will be billed


**Key screens:**


- Enrollment billing setup (part of enrollment workflow)
- Billing preview/calculator


#### Managing Invoices


**As a TL, I need to:**


- See all invoices (past, current, future)
- Filter invoices by: status (paid/unpaid/overdue), date range, family
- See invoice details (line items, amount, due date, payment status)
- Manually create an invoice (for fees, adjustments)
- Edit an invoice before it’s sent (change amount, add line items)
- Send invoice reminder emails
- Mark invoice as paid (if paid outside system - cash/check)
- Void an invoice
- See which invoices are overdue
- Send bulk reminders to all overdue families


**Key screens:**


- Family payment status view (invoices rolled up by family, filterable by who is up to date and who is not)
- Invoice list view (filterable table)
- Invoice detail view
- Create/edit invoice form
- Bulk reminder tool


#### Processing Payments


**As a TL, I need to:**


- See all payments received
- View payment details (date, amount, payment method, which invoice)
- Record manual payment (cash, check, external transfer)
- Refund a payment (if needed)
- See which payments failed (declined cards, bounced ACH)
- Retry failed payments
- Send receipt emails


**Key screens:**


- Payment list view
- Payment detail view
- Manual payment entry form
- Failed payments dashboard


#### Setting Up Autopay


**As a TL, I need to:**


- Enable autopay for a family
- See which families are on autopay
- Set autopay schedule (when charges process)
- Handle autopay failures (retry logic, notifications)


**Key screens:**


- Family billing settings (includes autopay toggle)
- Autopay management dashboard


#### Financial Reporting & Forecasting


**As a TL, I need to:**


- See financial dashboard:
  - Total revenue and expenses (month, year-to-date)
  - Outstanding balance (total owed by all families)
  - Overdue amount
  - Expected revenue (upcoming scheduled invoices)
  - Expected expenses
- See cash flow forecast (next 3 months, 6 months, 12 months)
- See income statement (revenue - expenses)
- Compare budget to actual
- See revenue by billing plan (which tuition structures are most common)
- See per-student revenue
- Export financial reports to PDF/Excel
- Export to QuickBooks format (for accountant)


**Key screens:**


- Financial dashboard (charts and key metrics)
- Cash flow forecast view
- Budget vs actual report that covers financials and key drivers such as enrollment and revenue per enrolled child
- Export tools


#### Managing Collections


**As a TL, I need to:**


- See all families with overdue balances
- See payment history for a family
- Add notes to family account (e.g., “payment plan agreed”)
- Send personalized collection emails
- Set up payment plans for struggling families
- Suspend/unenroll child if severely delinquent (rare, but needed)
- Track collection efforts


**Key screens:**


- Collections dashboard (overdue families)
- Family account detail view
- Payment plan setup wizard
- Communication log


### Family Workflows


#### Viewing Bills


**As a family, I need to:**


- See all my invoices (past and upcoming)
- See invoice details (what I’m being charged for)
- See payment due dates
- See my payment history
- See my current balance (what I owe)
- Download invoice PDFs


**Key screens:**


- Family billing dashboard
- Invoice list
- Invoice detail view


#### Making Payments


**As a family, I need to:**


- Pay an invoice by credit card or bank account (ACH)
- Save payment method for future use
- Set up autopay (automatically pay invoices on due date)
- Receive email receipt after payment
- See confirmation of payment in app


**Key screens:**


- Payment interface
- Payment method management
- Autopay setup


#### Managing Payment Methods


**As a family, I need to:**


- Add a credit card or bank account
- Update my payment method
- Remove old payment methods
- Set a default payment method
- See which payment method will be charged for autopay


**Key screens:**


- Payment method list
- Add/edit payment method form (PCI-compliant)


-----


## 3. CLASSROOM CONTEXT


### Teacher-Leader & Staff Workflows


#### Daily Attendance


**As a TL or staff, I need to:**


- See my classroom roster for today
- Quickly mark each child present or absent
- Add absence note (sick, vacation, other)
- See who’s been marked present/absent
- Change attendance if mistake was made
- Add planned absences in advance
- See attendance summary for the week/month


**Key screens:**


- Daily attendance view (simple checklist, optimized for tablet)
- Attendance history view
- Attendance reports


#### Logging Presentations


**As a TL or staff, I need to:**


- Select a child
- Select a lesson from curriculum scope & sequence (organized by area: practical life, sensorial, math, language, cultural)
- Mark that I presented this lesson to this child today
- Add notes about the presentation (how it went, child’s response)
- See what I’ve presented to this child previously
- See what this child has been presented vs. what they haven’t


**Key screens:**


- Quick log interface (child selector + lesson selector + notes) - for individual child or for group of children
- Define common groups of children to support quick log interface
- Child’s presentation history including which lessons presented/not presented laid out against curriculum scope and sequence


#### Tracking Independent Work


**As a TL or staff, I need to:**


- During or after work cycle, record what each child chose to work on
- Select child and lesson(s) they worked on
- Optionally note duration or quality of focus
- Add observations about their work
- See patterns in what child chooses (do they avoid certain areas?)


**Key screens:**


- Work cycle logging (bulk entry for multiple children)
- Child work choice history
- Work choice patterns report


#### Writing Observations


**As a TL or staff, I need to:**


- Write detailed observation about a child
- Include date and context
- Tag to developmental domains (physical, cognitive, social-emotional, language)
- Tag to curriculum areas
- Add photos to observation
- Mark observation as “share with family” or “internal only”
- Save as draft or publish
- Edit published observations
- Delete observations


**Key screens:**


- Observation editor (rich text, photo upload)
- Child observation history
- Observation templates for common milestones


#### Managing Photos & Portfolio


**As a TL or staff, I need to:**


- Take photo on tablet/phone
- Tag photo to one or more children (ideally prepopulate using facing recognition)
- Add caption
- Add photo to child’s portfolio
- Share photo with family (or keep internal)
- Organize photos by date, child, or activity
- Bulk upload photos
- Delete photos


**Key screens:**


- Photo capture interface (camera integration)
- Photo gallery (filterable by child, date)
- Photo detail/edit view
- Child portfolio view (all photos, work samples, observations)


#### Classroom Management


**As a TL or staff, I need to:**


- See my classroom roster
- See which children are enrolled in my classroom
- Add/remove children from classroom (if co-TL)
- Add notes about classroom environment or changes


**Key screens:**


- Classroom dashboard
- Roster management
- Classroom notes/journal


#### Lesson Planning & Curriculum


**As a TL or staff, I need to:**


- Browse Montessori curriculum scope & sequence
- See lessons organized by area and level
- Read lesson descriptions and materials needed
- Add my own custom lessons
- Plan which lessons to present this week to whom
- See which lessons are “next” for each child based on their progress
- Mark lessons I need to review/practice before presenting


**Key screens:**


- Curriculum library (browsable hierarchy)
- Lesson detail view
- Weekly lesson planning view
- Child-specific lesson suggestions (based on readiness)


#### Progress Tracking & Reporting


**As a TL, I need to:**


- See overall progress for a child (which curriculum areas are strong, which need support)
- See progress across my classroom (are all children getting presentations in all areas?)
- Identify children who need more support in specific areas
- Complete parent-teacher conference forms and include progress reports from child portfolio, observations, and photos
- Generate printable version of conference forms


**Key screens:**


- Child progress dashboard (visual representation by curriculum area)
- Classroom progress overview
- Progress report generator (template-based)


### Family Workflows


#### Viewing Child’s Progress


**As a family, I need to:**


- See my child’s recent observations
- See photos of my child’s work and activities
- See what lessons have been presented to my child
- See my child’s attendance record
- View my child’s portfolio (all work samples, photos, milestones)
- Download/print progress reports


**Key screens:**


- Child dashboard (recent activity, observations, photos)
- Portfolio view (filterable timeline)
- Progress reports library


#### Engagement


**As a family, I need to:**


- Comment on observations and photos (optional, if school enables)
- Like/acknowledge updates
- Ask questions about curriculum or child’s progress


**Key screens:**


- Observation/photo detail with comment capability
- Messaging with teacher


-----


## 4. COMMUNICATION CONTEXT


### Teacher-Leader Workflows


#### Co-TL Communication


**As a TL, I need to:**


- Send message to my co-TL in a private channel
- See all message history with co-TL
- Search past conversations
- Share files/documents
- Mark important messages


**Key screens:**


- Co-TL message thread (always accessible)
- Search interface


#### Staff Communication


**As a TL, I need to:**


- Send message to all staff
- Send message to specific staff member
- Create channels for subset of staff (which can be defined based on the names of the staff or by roles which will allow a new person to see the thread when a role is shifted from one person to another)
- See who’s read messages
- Pin important announcements
- Archive old channels


**Key screens:**


- Staff channels list
- Channel message thread
- Compose message (with @ mentions)


#### Family Communication - Individual


**As a TL or staff, I need to:**


- Send message to a specific family about their child via a channel dedicated to that family that has all classroom staff in it as well
- Send private message to a specific family
- See message history with that family
- Attach photos or files
- Mark conversation as needs follow-up
- See if family has read message
- Search my conversations with families


**Key screens:**


- Family message thread
- Conversation list (all families I’m talking to)
- Compose message interface


#### Family Communication - Broadcast


**As a TL, I need to:**


- Send announcement to all families
- Send announcement to specific classroom
- Send announcement to subset of families (e.g., “all 4-year-olds”)
- Use tags to define groups of families/children so that subset communication is flexible
- Schedule announcement for future send
- See who’s read announcement
- Include attachments (PDFs, photos)
- Preview announcement before sending


**Key screens:**


- Group definer
- Compose announcement (with audience selector)
- Announcement history
- Read receipt view


#### Managing Channels


**As a TL, I need to:**


- Create channels for different topics or groups
- Add/remove people from channels
- Set channel permissions (who can post, who can view)
- Archive inactive channels
- Pin important messages in channel
- Mute notifications for specific channels


**Key screens:**


- Channel list (all channels)
- Channel settings/management
- Create channel wizard


### Staff Workflows


#### Staff Communication


**As staff, I need to:**


- See all staff channels I’m part of
- Post messages to channels
- Reply to messages
- See announcements from leadership
- Search messages


**Key screens:**


- Channel list
- Message threads
- Search


#### Family Communication


**As staff, I need to:**


- Message families about their children (if I have permission)
- See message history
- Share photos and observations


**Key screens:**


- Family message list
- Message thread


### Family Workflows


#### Receiving Updates


**As a family, I need to:**


- Receive messages from my child’s teachers
- See school announcements
- Get notifications (email, text, or in-app) when new message arrives
- Be able to respond to messages via text - ie, if family opts for text notifications and TL sends a message to them, it should be also sent as a text, and if user responds, that should go back into channel and TL would be notified according to TL preferences
- Mark messages as read
- Archive old messages


**Key screens:**


- Inbox (messages and announcements)
- Message thread
- Notification preferences


#### Messaging Teachers


**As a family, I need to:**


- Send message to my child’s teacher
- Ask questions about my child, school policies, events
- See message history
- Attach photos or files if needed
- Know when teacher has read my message


**Key screens:**


- Compose message to teacher or all classroom staff
- Compose message to other parent or group of parents
- Message thread


-----


## 5. EVENTS & CALENDAR CONTEXT


### Teacher-Leader Workflows


#### Managing Calendar


**As a TL, I need to:**


- Create school calendar events (holidays, breaks, teacher work days) - starting with a sensible default calendar that is defined network wide
- Edit/delete events
- Set event visibility (staff only, or families too)
- See calendar in month/week/list view
- Color-code events by type
- Export calendar to Google Calendar or iCal
- Subscribe to the school calendar via Google Calender


**Key screens:**


- Calendar view (month/week/day)
- Create/edit/delete event form 
- Calendar settings


#### Creating Events Requiring RSVP


**As a TL, I need to:**


- Create event (e.g., “Fall Festival”)
- Set date, time, location, description
- Enable RSVP tracking
- See who’s RSVP’d (yes/no/maybe)
- Send reminder to families who haven’t responded
- Export RSVP list


**Key screens:**


- Event creation form (with RSVP toggle)
- Event detail with RSVP list
- RSVP tracking dashboard


#### Creating Sign-Up Sheets


**As a TL, I need to:**


- Create sign-up sheet (e.g., “Parent-Teacher Conference Slots”)
- Define time slots or items to sign up for
- Set capacity per slot (e.g., “3 volunteers needed for field trip”)
- See who’s signed up for each slot
- Send reminders to families to sign up
- Close sign-ups when full or deadline reached
- Export sign-up list


**Key screens:**


- Sign-up sheet creation wizard
- Slot management (add/remove/edit slots)
- Sign-up tracking view (who signed up for what)


#### Parent-Teacher Conferences


**As a TL, I need to:**


- Create conference schedule (e.g., “15-minute slots Nov 10-12”)
- Identify times I’m available
- Let families choose their slot
- Decide whether to allow for zoom conferences, in person conferences, or both
- See my conference schedule
- Send reminders to families who signed up
- Add notes after each conference


**Key screens:**


- Conference scheduler setup
- My conference schedule view
- Conference notes form


### Family Workflows


#### Viewing Calendar


**As a family, I need to:**


- See school calendar (holidays, events, important dates)
- Filter by event type
- Add school events to my personal calendar (export or subscribe)
- Get reminders for upcoming events


**Key screens:**


- Calendar view
- Event detail


#### RSVPing to Events


**As a family, I need to:**


- See events requiring RSVP
- RSVP yes/no/maybe
- Change my RSVP
- Add event to my calendar


**Key screens:**


- Event detail with RSVP button
- My RSVPs list


#### Signing Up


**As a family, I need to:**


- See sign-up sheets (volunteer opportunities, conference slots, etc.)
- See available slots
- Sign up for a slot
- See what I’ve signed up for
- Cancel my sign-up if needed
- Get reminders about what I signed up for


**Key screens:**


- Sign-up sheet list
- Sign-up sheet detail (slot selection)
- My sign-ups dashboard


-----


## 6. SCHOOL SETTINGS & ADMINISTRATION


### Teacher-Leader Workflows


#### School Profile


**As a TL, I need to:**


- Edit school basic info (name, address, phone, email, website)
- Upload school logo
- Set school hours
- Set school year calendar (start/end dates)
- Add school description and mission


**Key screens:**


- School profile editor


#### User Management


**As a TL, I need to:**


- Invite new staff members (email invitation)
- Set staff roles and permissions
- Deactivate staff members who leave
- See list of all users (staff, families, board)
- Reset passwords for users who are locked out
- Manage my co-TL’s permissions


**Key screens:**


- User list (filterable by role)
- Invite user form
- User profile/permissions editor


#### Classroom Setup


**As a TL, I need to:**


- Create classrooms (e.g., “Primary Classroom”, “Elementary Classroom”)
- Assign lead teachers and other staff to classrooms
- Set classroom capacity
- Assign children to classrooms
- Archive old classrooms
- Also create non-classroom programs (e.g., before school care, after school care)


**Key screens:**


- Classroom list
- Program list
- Classroom settings editor


#### Tuition & Fee Setup


**As a TL, I need to:**


- Create and edit billing plans (described in Billing section)
- Set school-wide billing policies (late fees, grace periods)
- Configure payment methods accepted
- Set up scholarship/financial aid rules


**Key screens:**


- Billing settings
- Billing plan library


#### Enrollment Settings


**As a TL, I need to:**


- Customize application form (add/remove questions)
- Set required documents for enrollment
- Create email templates (acceptance, waitlist, etc.)
- Set enrollment policies (sibling priority, etc.)
- Configure lottery settings if used


**Key screens:**


- Enrollment settings dashboard
- Application form builder
- Email template editor


#### Communication Settings


**As a TL, I need to:**


- Set who can message families (all staff vs. lead teachers only)
- Configure notification preferences
- Create message templates for common communications
- Set auto-responses (e.g., “We’ll respond within 24 hours”)


**Key screens:**


- Communication settings
- Template library


#### Curriculum Settings


**As a TL, I need to:**


- Choose which Montessori scope & sequence to use (AMI, AMS, custom)
- Add custom lessons to curriculum
- Set which curriculum areas are active for my school
- Customize developmental domains/milestone categories


**Key screens:**


- Curriculum settings
- Custom lesson editor


#### Reports & Analytics


**As a TL, I need to:**


- Run enrollment reports (current enrollment, historical trends)
- Run financial reports (described in Billing section)
- Run attendance reports
- Run waitlist reports
- Export data for external analysis


**Key screens:**


- Reports dashboard (list of available reports)
- Report parameters (date range, filters)
- Report results (table/chart)
- Export options


#### Data Export & Backup


**As a TL, I need to:**


- Export all my school’s data (families, children, enrollments, financial)
- Download backup of photos and documents
- Export to QuickBooks
- Print reports for board meetings


**Key screens:**


- Data export interface
- Export history (past downloads)


-----


## 7. TEACHER ROLE DIVISION


### Teacher-Leader Workflows


#### Defining Responsibilities


**As a TL, I need to:**


- Create/edit/delete roles and responsibilities for school building off of sensible default (each role should have a purpose, domain (optional), estimated time commitment, a list of specific accountabilities - and we should have the ability to add a checklist or log to a role so that the role holder will have something to fill out saying each time they do the role or making note about something that happened as they do the role)
- See clear overview of how responsibilities are divided
- Assign curriculum areas to each co-TL:
  - E.g., “TL1 handles Math and Language; TL2 handles Practical Life, Sensorial, and Cultural”
- Assign operational responsibilities:
  - E.g., “TL1 handles billing and finances; TL2 handles enrollment and family communication”
- Edit assignments as needed
- In preparation for role division conversation, look at all roles and mark them as “I would be excited to do this role / neutral / I would find it depleting to do this role” and “I have experience that would make me good at this role / neutral / I do not have relevant experience for this role”
- Go through the role division process with co-TL with visibility to each persons answer to the previous question
- See which children each TL is primary contact for
- Assign children to primary teacher


**Key screens:**


- Role list review
- Role create/edit form
- Role division dashboard (visual representation of split) 
- Curriculum area assignment editor with answers to above questions
- Operational responsibility assignment editor with answers to above questions
- Child assignment to primary teacher


#### Working Within Division


**As a TL, I need to:**


- See tasks and notifications relevant to my areas
- Filter views by my responsibilities
- Still see full school picture but with my areas highlighted
- Delegate specific tasks to co-TL when needed
- Mark that I did something that is in the role’s checklist
- Add notes when relevant to include as part of my implementation of the role


**Key screens:**


- Filtered views throughout app based on role assignments
- Role check lists based on day/week/month
- Task delegation interface


-----


## 8. TASKS & REMINDERS


### Teacher-Leader & Staff Workflows


#### Personal Tasks


**As a TL or staff, I need to:**


- Create tasks for myself (e.g., “Call Maya’s parents about progress”)
- Set due dates
- Mark tasks complete
- See my task list sorted by due date
- Filter tasks by type or area
- Add notes to tasks


**Key screens:**


- My tasks list
- Create/edit task form
- Task detail view


#### Shared Tasks


**As a TL, I need to:**


- Create task and assign to co-TL or staff
- See all tasks assigned to team members
- Mark tasks as complete
- Add comments on tasks
- Set task priority
- Get notifications when assigned a task


**Key screens:**


- Team tasks dashboard
- Task assignment interface
- Task comments/activity log


#### Automated Reminders


**As a TL, I need to:**


- Get automatic reminders about:
  - Overdue invoices
  - Missing enrollment documents
  - Upcoming events I’m responsible for
  - Unanswered family messages
  - Children with excessive absences
- Customize which reminders I receive
- Snooze reminders


**Key screens:**


- Notification center (all alerts and reminders)
- Notification preferences


-----


## 9. FAMILY PORTAL OVERVIEW


### What Families See (Summary)


**Family Dashboard:**


- My children (quick access to each child’s info)
- Unread messages
- Upcoming events
- Outstanding balance
- Recent photos/observations


**Navigation:**


- My Children (child profiles, progress, photos)
- Messages (conversations with teachers or with follow parents)
- Billing (invoices, payments, payment methods)
- Calendar & Events (school calendar, RSVPs, sign-ups)
- School Info (contact, handbook, policies)
- My Account (profile, settings, notification preferences)


-----


## 10. GOVERNANCE




### TL Workflows


**As a TL, I need to:**


- Set board meeting agendas
- Upload materials
- Access meeting materials
- Review school performance metrics- Download reports for board meetings
- Add/remove board members


**Key screens:**


- Board dashboard (high-level metrics)
- Financial reports
- Enrollment reports
- Document library (bylaws, policies, meeting minutes)
- Board members list (filterable active vs. not vs. all)
- Add board member (select from list of all TLs/staff at Wildflower or create new person record)
- Remove board member term


### Board Member Workflows


**As a board member, I need to:**


- See financial dashboards (revenue, expenses, cash flow)
- See enrollment trends
- Read aggregated reports (no individual child/family PII)
- Access meeting materials
- Review school performance metrics
- Download reports for board meetings


**Key screens:**


- Board dashboard (high-level metrics)
- Financial reports
- Enrollment reports
- Document library (bylaws, policies, meeting minutes)








-----


## 11. MOBILE & TABLET CONSIDERATIONS


### Design Requirements


**Tablet-first for teachers:**


- All classroom functions must work well on iPad/Android tablet
- Touch-friendly tap targets (min 44x44px)
- Quick-log interfaces optimized for speed
- Camera integration for photos
- Work offline when possible (sync when back online)
- Bottom navigation for key functions


**Phone for teachers (secondary):**


- Check messages
- Quick attendance
- View schedules
- Emergency access to key info
- Camera integration for photos


**Phone for families:**


- Primary interface for most families
- All functions accessible on phone
- Optimized for portrait orientation
- Easy payment flow on mobile
- Photo viewing optimized for small screen


-----


## 12. NOTIFICATION & ALERT SYSTEM


### Types of Notifications


**For Teacher-Leaders:**


- New enrollment application received
- Payment received
- Payment failed
- Invoice overdue
- New message from family
- Task assigned to you
- Event RSVP received
- Waitlist family accepted spot


**For Staff:**


- New message
- Task assigned
- Schedule change


**For Families:**


- New message from teacher
- New photo/observation shared
- Invoice due soon
- Payment processed
- Event reminder
- Sign-up reminder


### Notification Preferences


**Users can control:**


- Email notifications (on/off per type)
- In-app notifications (on/off per type)
- SMS notifications (on/off per type)
- Notification timing (immediate vs. daily digest)


-----


## 13. SEARCH & FILTERS


### What Users Need to Search/Filter


**Teacher-Leaders search for:**


- Families by name, individual parent/guardian names, child name, email, phone, race/ethnicity
- Children by name, age, classroom, enrollment status
- Invoices by family, amount, status, date
- Messages by sender, keyword, date
- Observations by child, curriculum area, date
- Events by type, date


**Families search for:**


- Messages by keyword, date
- Photos by child, date
- Observations by date, keyword


**Search should:**


- Be fast (results appear as you type)
- Search across relevant entities
- Support filters (combine search with filters)
- Show recent/frequent searches


-----


## Key Principles Across All Workflows


1. **Speed:** Common tasks (attendance, logging presentation, sending message) should take <30 seconds
1. **Mobile-friendly:** All features work on tablet; most work on phone
1. **Minimal clicks:** Reduce navigation depth; surface key actions
1. **Forgiving:** Easy to undo or correct mistakes
1. **Contextual:** Show the right info at the right time
1. **Accessible:** Clear language, good contrast, screen-reader friendly
1. **Offline-capable:** Key features work without internet (sync when connected)
1. **Smart defaults:** Pre-fill forms based on context
1. **Bulk actions:** When managing many items (invoices, messages), enable bulk operations
1. **Role-appropriate:** Each user sees only what’s relevant to their role


-----
________________
PART 3: TECHNICAL SPECIFICATION
Data Architecture Overview
WildflowerOS uses a multi-tenant architecture with the following key principles:
* Students and family privacy: teachers/staff from one school cannot see child/family data from another school without explicit permission from families. However, children will move from school to school and families will have children at multiple schools at the same time, so the approach to families and children needs to handle this without compromising data privacy requirements
* Shared person records: People (teachers, staff, board members) can work at multiple schools over time
* Network defaults: for every area where
* Tables with null school_id contain Foundation-provided defaults
* Airtable integration: airtable_id fields enable connection to existing databases
* School type gating: Financial features controlled by school_type field
* Soft deletes: Critical records use soft deletes for FERPA compliance and audit trails
Database Schema: Core Entities
Schools
Table: schools
* id (primary key)
* airtable_id (for external database connection)
* school_type (enum: independent | charter) — controls feature availability
* name
* slug (URL-friendly identifier)
* address (JSONB: street, city, state, zip)
* phone, email, website
* logo_url
* timezone
* settings (JSONB: billing policies, enrollment settings, etc.)
* created_at, updated_at
Table: school_years
* id, school_id (FK)
* name (e.g., 2024-25)
* start_date, end_date
People
Table: people
Universal person entity spanning the network.
* id (primary key)
* airtable_id (for external database connection)
* first_name, last_name
* date_of_birth
* created_at, updated_at
Table: adult_school_affiliations
Links people to schools with roles over time.
* id, person_id (FK), school_id (FK)
* role (teacher_leader | staff | board_member)
* start_date, end_date (nullable for current)
* is_active
* created_at, updated_at
Table: families
Explicit family entity for billing and grouping.
* id (primary key)
* name (e.g., 'The Johnson Family')
* notes
* created_at, updated_at
Table: adult_family_members
Links people to families.
* id, family_id (FK), person_id (FK)
* role_in_family (parent | guardian | grandparent | other)
* is_primary_contact
* can_pickup
* receives_billing
* receives_communications
Table: children
* id (primary key)
* school_id (FK)
* family_id (FK)
* person_id (FK to people — children are also in people table)
* allergies (JSONB)
* dietary_restrictions (JSONB)
* medical_info (JSONB)
* created_at, updated_at
Table: email_addresses
* id (primary key)
* person_id (FK)
* email_type (personal | work)
* email
* is_active
* is_primary


Table: phone_numbers


* id (primary key)
* person_id (FK) or family_id (FK)
* phone_type (mobile | landline)
* phone
* is_active
* is_primary


Table: addresses


* id (primary key)
* person_id (FK) or family_id (FK)
* address_type (home | work | other)
* address (JSONB)
* is_active
* is_primary


User Accounts
Table: users
* id (primary key)
* person_id (FK to people)
* email (unique)
* password_hash
* user_type (network_staff | school_user | family)
* foundation_permissions (JSONB: can_view_all_schools, can_view_summaries_only)
* last_login
* created_at, updated_at
Database Schema: Enrollment Context
Inquiries
Table: inquiries
* id, school_id (FK)
* parent_first_name, parent_last_name, email, phone
* child_first_name, child_birthdate
* child_race_ethnicity
* needs_scholarship (boolean), family_income_range
* message (text)
* status (new | contacted | tour_scheduled | application_sent | enrolled | declined)
* notes (text)
* inquiry_date, created_at, updated_at
Applications
Table: applications
* id, school_id (FK), inquiry_id (FK, nullable)
* child_id (FK — created during application)
* family_id (FK)
* status (received | under_review | accepted | waitlisted | declined | enrolled)
* application_data (JSONB — all form responses)
* documents_status (JSONB — checklist of required docs)
* internal_notes (text)
* submitted_at, reviewed_at, decision_date, created_at, updated_at
Lottery System
Table: lotteries
* id, school_id (FK), school_year_id (FK)
* name
* status (setup | open | closed | completed)
* spots_available
* priority_categories (JSONB — sibling, staff child, etc.)
* run_date
* created_at, updated_at
Table: lottery_entries
* id, lottery_id (FK), application_id (FK)
* priority_category
* random_number (generated at lottery run)
* result (selected | waitlisted | not_selected)
* result_position
Database Schema: Billing Context
Available only to schools where school_type = 'independent'.
Billing Plans
Table: billing_plans
* id, school_id (FK)
* name (e.g., 'Full-time Monthly')
* description
* amount (decimal)
* frequency (monthly | quarterly | semi_annual | annual)
* payment_schedule (JSONB — when invoices are generated)
* duration_months
* is_active
* created_at, updated_at
Invoices
Table: family_invoices
* id, school_id (FK), child_id (FK), family_id (FK)
* invoice_number (unique per school)
* amount (decimal)
* due_date
* status (draft | sent | paid | overdue | void)
* line_items (JSONB array)
* notes (text)
* sent_at, paid_at, created_at, updated_at
Funding Sources
Table: funding_sources
Government programs, scholarships, contracted slots.
* TBD
Table: child_funding
Links children to funding sources.
* id, child_id (FK), funding_source_id (FK)
* amount, frequency
* start_date, end_date
* status (active | pending | expired)
Database Schema: Financial Context
Available only to schools where school_type = 'independent'.
Financial Philosophy: Hybrid Approach
Wildflower schools have two distinct financial needs:
Operational Finance (Daily): "Do I have money? Who owes me? What do I need to pay?" Teacher-leaders interact with this daily. Needs to be simple, fast, tablet-friendly. Cash-basis thinking: money in, money out.
Compliance Accounting (Quarterly/Annual): "990 filings, audits, board reports, tax prep." Teacher-leaders should never have to think about this. Handled by school's accountant or bookkeeper. Requires accrual basis, chart of accounts, proper categorization.
WildflowerOS handles operational finance natively with simple, intuitive tools. Compliance accounting is supported through QuickBooks export — not live sync — allowing accountants to pull data quarterly or annually for proper bookkeeping.
Income Tracking
Table: income_categories
Simple categories for income. Not a chart of accounts.
* id (primary key)
* school_id (FK, nullable for network defaults)
* name (e.g., 'Tuition', 'Donations', 'Grants', 'Fees')
* is_default (boolean)
* created_at, updated_at
Table: income_records
Individual income entries. Invoices create income_records automatically when paid.
* id (primary key)
* school_id (FK)
* category_id (FK to income_categories)
* family_id (FK, nullable — for non-tuition income)
* invoice_id (FK, nullable — links to invoice if from billing)
* amount (decimal)
* description (text)
* received_date (date)
* payment_method (cash | check | ach | card | other)
* reference_number (text, nullable — check number, transaction ID)
* notes (text)
* recorded_by_user_id (FK)
* created_at, updated_at
Expense Tracking
Table: expense_categories
Simple categories for expenses. Not a chart of accounts.
* id (primary key)
* school_id (FK, nullable for network defaults)
* name (e.g., 'Rent', 'Supplies', 'Insurance', 'Professional Development')
* is_default (boolean)
* created_at, updated_at
Table: expenses
Bills, purchases, and other outgoing money.
* id (primary key)
* school_id (FK)
* category_id (FK to expense_categories)
* vendor_name (text)
* amount (decimal)
* description (text)
* expense_date (date)
* due_date (date, nullable)
* status (pending | paid)
* paid_date (date, nullable)
* payment_method (cash | check | ach | card | other)
* reference_number (text, nullable)
* receipt_url (text, nullable)
* notes (text)
* recorded_by_user_id (FK)
* created_at, updated_at
Table: reimbursements
Staff reimbursement requests.
* id (primary key)
* school_id (FK)
* requested_by_user_id (FK)
* category_id (FK to expense_categories)
* amount (decimal)
* description (text)
* expense_date (date)
* receipt_url (text)
* status (submitted | approved | paid | rejected)
* approved_by_user_id (FK, nullable)
* approved_at (timestamp, nullable)
* paid_date (date, nullable)
* notes (text)
* created_at, updated_at
Budget Tracking
Table: budgets
Annual or school-year budgets.
* id (primary key)
* school_id (FK)
* school_year_id (FK)
* name (e.g., '2024-25 Operating Budget')
* status (draft | active | closed)
* notes (text)
* created_at, updated_at
Table: budget_lines
Individual budget line items.
* id (primary key)
* budget_id (FK)
* line_type (income | expense)
* category_id (FK to income_categories or expense_categories)
* budgeted_amount (decimal)
* notes (text)
* created_at, updated_at
Payment Processing
Table: payment_accounts
Connected payment processor accounts (Stripe, etc.).
* id (primary key)
* school_id (FK)
* provider (stripe)
* provider_account_id (text)
* status (pending | active | disconnected)
* settings (JSONB — fees, payout schedule, etc.)
* created_at, updated_at
Table: payments
Payment transactions from families.
* id (primary key)
* school_id (FK)
* family_id (FK)
* invoice_id (FK, nullable)
* amount (decimal)
* payment_method (ach | card | check | cash | other)
* provider_transaction_id (text, nullable)
* status (pending | completed | failed | refunded)
* processed_at (timestamp)
* notes (text)
* created_at, updated_at
Table: autopay_enrollments
Families enrolled in automatic payments.
* id (primary key)
* family_id (FK)
* payment_method_id (FK to family_payment_methods)
* status (active | paused | cancelled)
* charge_day_of_month (integer, 1-28)
* created_at, updated_at
Table: family_payment_methods
Stored payment methods for families.
* id (primary key)
* family_id (FK)
* provider_payment_method_id (text)
* method_type (ach | card)
* last_four (text)
* is_default (boolean)
* status (active | expired | removed)
* created_at, updated_at
QuickBooks Export
Table: quickbooks_exports
Tracks export history for accountants.
* id (primary key)
* school_id (FK)
* exported_by_user_id (FK)
* export_type (income | expenses | all)
* date_range_start (date)
* date_range_end (date)
* file_url (text)
* record_count (integer)
* created_at
Database Schema: Classroom Context
Classrooms & Programs
Table: classrooms
* id, school_id (FK)
* name (e.g., 'Primary Classroom')
* age_range (e.g., '3-6')
* capacity
* is_active
* created_at, updated_at
Table: programs
Before/after care, summer programs.
* id, school_id (FK)
* name
* program_type (before_care | after_care | extended_day | summer)
* schedule (JSONB)
* is_active
Attendance
Table: attendance_records
Daily record per child.
* id, child_id (FK), classroom_id (FK)
* date
* status (present | absent | partial)
* absence_reason (sick | vacation | appointment | other)
* absence_notes
* recorded_by_user_id (FK), created_at, updated_at
Table: attendance_times
Arrival/departure timestamps.
* id, attendance_record_id (FK)
* time_type (arrival | departure)
* recorded_time
* recorded_by_user_id (FK)
Curriculum & Presentations
Table: curriculum_lessons
* id, school_id (FK, nullable for network defaults)
* curriculum_area (practical_life | sensorial | math | language | cultural)
* level
* name, description
* materials_needed
* prerequisites (JSONB array of lesson IDs)
* is_custom
Table: presentations
Lesson presentations to children.
* id, child_id (FK), lesson_id (FK)
* presented_by_user_id (FK)
* classroom_id (FK)
* presentation_date
* notes
* mastery_level (introduced | practicing | mastered)
Database Schema: Communication Context
Channels & Messages
Table: channels
* id, school_id (FK)
* name
* channel_type (co_tl | all_staff | staff_topic | family | child | announcement)
* description
* created_by_user_id (FK)
* is_archived
* created_at, updated_at
Table: channel_members
Supports both user and role-based membership.
* id, channel_id (FK)
* user_id (FK, nullable)
* role_id (FK, nullable) — for role-based membership
* can_post, added_at
Table: messages
* id, channel_id (FK)
* sender_user_id (FK)
* content (text)
* attachments (JSONB array)
* message_type (normal | announcement)
* scheduled_for (timestamp, nullable)
* read_by (JSONB array)
* pinned
* created_at, updated_at
SMS Integration
Table: external_messages
Tracks SMS/email sync.
* id, message_id (FK)
* external_channel (sms | email)
* external_id (from Twilio, etc.)
* direction (inbound | outbound)
* phone_number
* status (sent | delivered | failed)
* created_at
Database Schema: Events & Calendar Context
Events
Table: events
* id, school_id (FK)
* title, description
* start_datetime, end_datetime
* location
* visibility (staff_only | families)
* event_type (holiday | school_event | meeting | deadline)
* requires_rsvp
* created_by_user_id (FK)
* created_at, updated_at
Table: event_rsvps
* id, event_id (FK), user_id (FK)
* response (yes | no | maybe)
* responded_at
Sign-up Sheets
Table: signup_sheets
* id, school_id (FK), event_id (FK, nullable)
* title, description
* deadline
* is_open
* created_by_user_id (FK)
Table: signup_slots
* id, signup_sheet_id (FK)
* name
* start_time, end_time (nullable)
* capacity
* description
Table: signup_registrations
* id, slot_id (FK), user_id (FK)
* created_at
Database Schema: Teacher Role Division Context
Roles & Assignments
Table: roles
Role definitions with accountability tracking.
* id, school_id (FK, nullable for network defaults)
* name
* purpose
* domain (curriculum_area | operational | administrative)
* estimated_hours_per_week
* is_network_default
* created_at, updated_at
Table: role_accountabilities
Specific responsibilities.
* id, role_id (FK)
* description
* frequency (daily | weekly | monthly | as_needed)
* sort_order
Table: role_assignments
* id, role_id (FK), user_id (FK)
* assigned_at, ended_at
* assigned_by_user_id (FK)
Table: role_preferences
For role division conversations.
* id, role_id (FK), user_id (FK)
* excitement_level (excited | neutral | depleting)
* experience_level (experienced | neutral | inexperienced)
* created_at
Table: role_checklist_entries
Track completion of role responsibilities.
* id, role_assignment_id (FK), accountability_id (FK)
* completed_at
* notes
Database Schema: Tasks & Reminders Context
Tasks
Table: tasks
* id, school_id (FK)
* title, description
* due_date
* priority (low | normal | high | urgent)
* status (pending | in_progress | completed)
* assigned_to_user_id (FK)
* created_by_user_id (FK)
* related_entity_type, related_entity_id (for linking to children, families, etc.)
* created_at, updated_at
Notifications
Table: notification_preferences
* id, user_id (FK)
* notification_type
* email_enabled, in_app_enabled, sms_enabled
* timing (immediate | daily_digest)
Table: notifications
* id, user_id (FK)
* notification_type
* title, content
* related_entity_type, related_entity_id
* is_read
* snoozed_until
* created_at
Database Schema: Compliance & Safety Context
Incident Reports
Table: incident_reports
* id, school_id (FK), child_id (FK)
* incident_date, incident_time
* incident_type (injury | accident | behavior | illness | other)
* location
* description
* action_taken
* witnesses (JSONB array)
* reported_by_user_id (FK)
* parent_notified_at
* parent_signature_url
* parent_signed_at
* created_at, updated_at
Staff Credentials
Table: staff_credentials
* id, person_id (FK)
* credential_type (background_check | cpr_certification | montessori_training | first_aid | etc.)
* issuing_organization
* issue_date, expiration_date
* document_url
* status (active | expiring_soon | expired)
* verified_by_user_id (FK), verified_at
* created_at, updated_at
Documents
Table: documents
Universal document storage.
* id, school_id (FK)
* uploaded_by_user_id (FK)
* filename, url, file_type
* related_entity_type (application | enrollment | child | school | staff)
* related_entity_id
* document_category (birth_certificate | immunization | medical_form | photo_release | etc.)
* status (pending | approved | rejected)
* created_at
Database Schema: Templates & Audit
Email Templates
Table: email_templates
* id, school_id (FK, nullable for network defaults)
* name
* template_type (inquiry_response | tour_invite | application_received | acceptance | waitlist | decline | invoice_reminder | etc.)
* subject
* body (with merge field placeholders)
* is_network_default
* created_at, updated_at
Audit Logging
Table: audit_logs
Track all changes for compliance.
* id, school_id (FK)
* user_id (FK)
* action (create | update | delete)
* entity_type
* entity_id
* changes (JSONB — old and new values)
* ip_address
* created_at
________________


PART 4: ADDITIONAL CONSIDERATIONS
Key Implementation Principles
1. Speed: Common tasks (attendance, logging presentation, sending message) should take <30 seconds
2. Mobile-friendly: All features work on tablet; most work on phone
3. Minimal clicks: Reduce navigation depth; surface key actions
4. Forgiving: Easy to undo or correct mistakes
5. Contextual: Show the right info at the right time
6. Accessible: Clear language, good contrast, screen-reader friendly
7. Smart defaults: Pre-fill forms based on context
8. Bulk actions: When managing many items, enable bulk operations
9. Role-appropriate: Each user sees only what's relevant to their role
Integration Points
* Airtable: Via airtable_id fields on schools and people tables
* QuickBooks: Export capability for accountants (not live sync)
* Payment processing: Stripe for ACH and card payments
* SMS gateway: Twilio for two-way SMS
* Email: SendGrid for transactional email
* Calendar: Google Calendar sync
* Bank connections: Plaid for balance visibility
Future Phase Considerations
Phase 2 Candidates
* Staff time tracking and timecard management
* Payroll integration
* Advanced fundraising and donor management
* Food program support (CACFP)
* Infant/toddler-specific features
* Room ratio monitoring
* Advanced check-in/out (QR codes, PIN codes)
Phase 3 Candidates
* High school/adolescent program support
* Cross-school transfers
* Facilities management
* Bus/transportation tracking
* AI-powered lesson recommendations


— End of Specification —
Document Version 2.1 | December 2024