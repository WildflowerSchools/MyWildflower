// Public terms of use (the end-user agreement for the QuickBooks, Stripe and Gusto app listings).
import LegalPage, { Section, P, Bullets, SUPPORT } from "@components/legal/LegalPage";
import { Link } from "@ui";

export default function TermsOfUse() {
  return (
    <LegalPage title="Terms of use" updated="December 16, 2026">
      <P>
        These terms cover your use of MyWildflower, which the Wildflower Foundation provides to Wildflower schools and
        the people who run them. By using MyWildflower, or by connecting an outside account to it, you agree to them.
      </P>

      <Section title="Who may use it">
        <P>
          MyWildflower is for teacher leaders, staff and board members of Wildflower schools, people starting a
          Wildflower school, and Wildflower Foundation staff. Keep your sign-in to yourself, and use the app only for your
          own school's work. The Wildflower community's{" "}
          <Link href="https://connected.wildflowerschools.org/series/4409942/posts/4409924-wildflower-s-community-norms" target="_blank">norms</Link>,{" "}
          <Link href="https://connected.wildflowerschools.org/series/4409942/posts/4409908-wildflower-s-shared-values" target="_blank">values</Link> and{" "}
          <Link href="https://connected.wildflowerschools.org/series/4676209-series-network-policies" target="_blank">policies</Link> apply.
        </P>
      </Section>

      <Section title="Your school's information">
        <P>
          Your school owns the information it enters or connects. You are responsible for having the right to put it in
          MyWildflower and to connect the accounts you connect. How we handle it is described in the{" "}
          <Link href="/privacy">privacy policy</Link>.
        </P>
      </Section>

      <Section title="Connected accounts">
        <Bullets items={[
          "Connecting QuickBooks Online, Stripe, Gusto, Transparent Classroom or another service is optional, and only someone at the school can do it.",
          "MyWildflower only reads from connected services. It does not make changes, move money or send anything on your behalf.",
          "Your use of each service is still governed by that service's own terms.",
          "You can disconnect a service at any time from MyWildflower, or from the service itself.",
        ]} />
      </Section>

      <Section title="Acceptable use">
        <Bullets items={[
          "Don't try to get at another school's information or another person's account.",
          "Don't interfere with the app, probe it for weaknesses, or overload it.",
          "Don't use it for anything unlawful.",
        ]} />
      </Section>

      <Section title="Guidance, not professional advice">
        <P>
          MyWildflower shows numbers from your own records and shares Wildflower's guidance. It is not legal, tax,
          accounting or financial advice. Check important decisions with the right professional and with your board.
        </P>
      </Section>

      <Section title="No warranty">
        <P>
          MyWildflower is provided as is and as available. We work to keep it accurate and running, but we don't promise
          it will be error-free or always available, or that information read from connected services is complete or
          current.
        </P>
      </Section>

      <Section title="Limits on liability">
        <P>
          To the extent the law allows, the Wildflower Foundation is not liable for indirect or consequential losses from
          using MyWildflower, including lost data or decisions made using information shown in it.
        </P>
      </Section>

      <Section title="Ending use and changes">
        <P>
          You can stop using MyWildflower at any time. We may suspend access that breaks these terms. If we change these
          terms we will update the date above, and continuing to use the app means you accept the change.
        </P>
      </Section>

      <Section title="Contact">
        <P>Questions about these terms go to {SUPPORT}.</P>
      </Section>
    </LegalPage>
  );
}
