// Public privacy policy (linked from the QuickBooks, Stripe and Gusto app listings).
import LegalPage, { Section, P, Bullets, SUPPORT } from "@components/legal/LegalPage";

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="December 16, 2026">
      <P>
        MyWildflower is a tool the Wildflower Foundation provides to teacher leaders, staff and board members of
        Wildflower schools, and to Foundation staff, to help start and run their schools. This page explains what
        information MyWildflower keeps, why, and the choices you have.
      </P>

      <Section title="What we collect">
        <Bullets items={[
          "Your account: your name, email address and sign-in details, and the schools and roles you belong to.",
          "What you and your school enter: school plans, budgets, enrollment, staff, board records, forms, documents and support requests.",
          "Information from accounts your school chooses to connect, described below.",
          "Basic usage records, such as when you sign in and errors the app hits, so we can keep it working.",
        ]} />
      </Section>

      <Section title="Accounts your school connects">
        <P>
          A school can connect services such as QuickBooks Online, Stripe, Gusto and Transparent Classroom. Someone at the
          school (or Wildflower staff, at the school's request) starts each connection, and the school can disconnect it
          at any time.
        </P>
        <Bullets items={[
          "MyWildflower only reads from these services. It does not create, change or delete anything in them.",
          "It reads what it needs to show the school its own finances and enrollment: for example account balances, profit and loss, open bills and invoices, loans, tuition payments, payroll totals, and enrolled children and families.",
          "Sign-in tokens for these services are stored encrypted and are used only to read that school's data.",
          "When a school disconnects a service, MyWildflower asks the service to revoke its access and stops reading from it.",
        ]} />
      </Section>

      <Section title="How we use information">
        <Bullets items={[
          "To run MyWildflower for your school and show you your own information.",
          "So Wildflower Foundation staff can support your school, as they do today.",
          "To keep the app secure and fix problems.",
        ]} />
        <P>We do not sell personal information, and we do not use it for advertising.</P>
      </Section>

      <Section title="Who can see it">
        <Bullets items={[
          "People at your school who have a MyWildflower account for it.",
          "Wildflower Foundation staff who support schools.",
          "Service providers that host and run the app for us (for example hosting, email and AI services that answer questions in the app), only to provide those services.",
          "Others when the law requires it.",
        ]} />
      </Section>

      <Section title="Keeping and removing information">
        <P>
          We keep information while your school uses MyWildflower and as long as the Foundation needs it to support the
          school. To ask what we hold about you, or to have it corrected or removed, email {SUPPORT}.
        </P>
      </Section>

      <Section title="Security">
        <P>
          Information is sent over encrypted connections, access is limited to the people above, and connected-service
          tokens are encrypted when stored. No system is perfectly secure, and we will tell affected schools if we learn
          of a breach that affects their information.
        </P>
      </Section>

      <Section title="Children">
        <P>
          MyWildflower is for adults who run schools. Schools may keep records about enrolled children in it, and those
          records are used only to run the school.
        </P>
      </Section>

      <Section title="Changes and questions">
        <P>
          If we change this policy we will update the date above. Questions go to {SUPPORT}.
        </P>
      </Section>
    </LegalPage>
  );
}
