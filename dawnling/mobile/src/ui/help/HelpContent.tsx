// What "Get help now" shows (spec 6.1, 10.11). First view, top to bottom: call the emergency number, the
// seven emergency signs, the crisis line, the alcohol helpline, the support person or [Add a person]; then
// the line that is true anywhere, and the rows the root gate allows. Everything comes from bundled content
// and the bundled registry, so it works with no network, in onboarding, under the lock, on the age re-check
// gate, while paused and on the recovery screen.
//
// `HelpSheet` wraps this in the overlay; the full-screen `/help` route can render it as its body.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';

import { COUNTRIES } from '@/contracts/constants';
import { fillSlots } from '@/contracts/copy';
import { countryFromRegionCode } from '@/contracts/defaults';
import type { Region } from '@/contracts/ports/safety';
import { usePorts, useRootGate, useSafetyKit } from '@/contracts/ports/react';
import { ROUTES } from '@/contracts/routes';
import { HELP_ROW_GATES, isAvailableAtGate, isCardActionAvailable } from '@/contracts/safetyCards';
import type { PlaceholderKind } from '@/contracts/safetyCards';
import { TEST_IDS } from '@/contracts/testIds';
import type { CountryCode } from '@/contracts/types';

import { useKitNavigation } from '../navigation';
import { AppText, Small } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import type { ButtonVariant } from '../primitives/Button';
import { OptionButton } from '../primitives/choices';
import { Banner } from '../primitives/feedback';
import { ListRow } from '../primitives/fields';
import { Divider } from '../primitives/layout';
import { fillTarget, regionLinks } from '../safety/actions';
import { HelplineRow } from '../safety/SafetyCard';
import { useTheme } from '../theme/ThemeProvider';

const countryName = (code: CountryCode): string => COUNTRIES.find((country) => country.code === code)?.name ?? code;

interface DialButtonProps {
  how: 'call' | 'text';
  number: string;
  label: string;
  variant: ButtonVariant;
  testID?: string;
}

/** A button that hands a number to the dialler or the message composer. The user completes it; the app sends nothing. */
function DialButton({ how, number, label, variant, testID }: DialButtonProps): ReactElement {
  const { dialer, diagnostics } = usePorts();
  const open = (): void => {
    const opening = how === 'call' ? dialer.call(number) : dialer.text(number);
    opening.catch((error: unknown) => diagnostics.record(error, null));
  };
  return <Button testID={testID} variant={variant} icon={how === 'call' ? 'phone' : 'message'} label={label} onPress={open} />;
}

export interface HelpContentProps {
  /** 'regions' opens on the country list (the travellers' switcher). Default 'main'. */
  initialView?: 'main' | 'regions';
}

export function HelpContent({ initialView = 'main' }: HelpContentProps): ReactElement {
  const theme = useTheme();
  const { copy, dialer, locale, diagnostics } = usePorts();
  const safety = useSafetyKit();
  const { gate } = useRootGate();
  const navigation = useKitNavigation();

  const [view, setView] = useState<'main' | 'regions'>(initialView);
  // Display only: switching here never changes the user's declared region (10.11 travellers).
  const [shownCountry, setShownCountry] = useState<CountryCode | null>(null);
  const [travelDismissed, setTravelDismissed] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);
  // Read once: where the device says it is, for the "Show numbers for {country}?" banner.
  const [deviceCountry] = useState<CountryCode>(() => countryFromRegionCode(locale.regionCode()));

  const declared = safety.region();
  const otherCountry = shownCountry !== null && shownCountry !== declared.country ? shownCountry : null;
  const switched = otherCountry !== null;
  const region: Region = otherCountry !== null ? { country: otherCountry, subRegion: null } : declared;
  const resolve = (kind: PlaceholderKind) => safety.resolve(kind, { region, surface: 'card' });
  // Wire text has one renderer; while another country's numbers are shown it is told which country.
  const render = (text: string): string => (switched ? safety.renderLine(text, {}, { region }) : safety.renderLine(text));
  const { helpline: helplineUrl, service: serviceUrl } = regionLinks(safety.registry(), region);

  const show = (country: CountryCode): void => {
    setShownCountry(country);
    setLinkFailed(false);
    setView('main');
  };
  const openLink = (url: string): void => {
    dialer
      .openUrl(url)
      .then((opened) => setLinkFailed(!opened))
      .catch((error: unknown) => {
        setLinkFailed(true);
        diagnostics.record(error, null);
      });
  };

  if (view === 'regions') {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="title" header>
          {copy.help.regionSwitcher}
        </AppText>
        <View accessibilityRole="radiogroup" accessibilityLabel={copy.help.regionSwitcher} style={{ gap: theme.spacing.sm }}>
          {COUNTRIES.map((country) => (
            <OptionButton
              key={country.code}
              testID={TEST_IDS.help.region(country.code)}
              label={country.name}
              selected={country.code === region.country}
              onPress={() => show(country.code)}
            />
          ))}
        </View>
        <AppText testID={TEST_IDS.help.anywhereLine} weight="medium">
          {copy.help.anywhere}
        </AppText>
        <Button variant="secondary" label={copy.common.back} icon="chevron-left" onPress={() => setView('main')} />
      </View>
    );
  }

  const emergency = resolve('emergency');
  const crisis = resolve('crisis_line');
  const alcohol = resolve('alcohol_helpline');
  const person = resolve('support_person');
  const signs = safety.template('help.signs');
  const showTravel = !travelDismissed && deviceCountry !== 'ZZ' && deviceCountry !== region.country;

  const personButtons: ReactElement[] = [];
  if (person.call !== null) {
    personButtons.push(
      <DialButton key="call" how="call" testID={TEST_IDS.help.supportPerson} variant="secondary" number={person.call} label={fillTarget(copy.actions.call, person.text)} />
    );
  }
  if (person.sms !== null) {
    personButtons.push(
      <DialButton
        key="text"
        how="text"
        testID={person.call === null ? TEST_IDS.help.supportPerson : undefined}
        variant="secondary"
        number={person.sms}
        label={fillTarget(copy.actions.text, person.text)}
      />
    );
  }
  if (person.supporter?.prefers === 'text') personButtons.reverse();

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {showTravel ? (
        <Banner
          kind="travel"
          testID={TEST_IDS.help.travelBanner}
          text={fillSlots(copy.help.travelBanner, { country: countryName(deviceCountry) })}
          action={{ label: copy.help.travelBannerAccept, onPress: () => show(deviceCountry), testID: TEST_IDS.help.travelBannerAccept }}
          secondAction={{ label: copy.help.travelBannerDismiss, onPress: () => setTravelDismissed(true), testID: TEST_IDS.help.travelBannerDismiss }}
        />
      ) : null}

      {/* 1. The emergency number: always present in some form (10.11). */}
      {emergency.call !== null ? (
        <DialButton
          how="call"
          testID={TEST_IDS.help.callEmergency}
          variant="emergency"
          number={emergency.call}
          label={fillTarget(copy.actions.call, emergency.text)}
        />
      ) : (
        <AppText testID={TEST_IDS.help.callEmergency} variant="title" weight="bold">
          {copy.help.dialLocalEmergency}
        </AppText>
      )}

      {/* 2. The seven emergency signs, from the bundled `help.signs` template. */}
      {signs !== null ? (
        <View testID={TEST_IDS.help.emergencySigns} style={{ gap: theme.spacing.sm }}>
          <AppText variant="title" header>
            {signs.title === '' ? copy.help.emergencySigns : render(signs.title)}
          </AppText>
          {signs.body.map((paragraph, index) => (
            <AppText key={`${index}:${paragraph}`}>{render(paragraph)}</AppText>
          ))}
        </View>
      ) : (
        <Button testID={TEST_IDS.help.emergencySigns} variant="secondary" label={copy.help.emergencySigns} onPress={() => navigation.push(ROUTES.helpSigns)} />
      )}

      <Divider />

      {/* 3. The crisis line, or [Find a helpline]. */}
      <View style={{ gap: theme.spacing.sm }}>
        {crisis.entry !== null ? <HelplineRow kind="crisis_line" entry={crisis.entry} /> : null}
        {crisis.call !== null ? (
          <DialButton how="call" testID={TEST_IDS.help.crisisLine} variant="primary" number={crisis.call} label={fillTarget(copy.actions.call, crisis.text)} />
        ) : null}
        {crisis.sms !== null ? (
          <DialButton
            how="text"
            testID={crisis.call === null ? TEST_IDS.help.crisisLine : undefined}
            variant="secondary"
            number={crisis.sms}
            label={fillTarget(copy.actions.text, crisis.text)}
          />
        ) : null}
        {crisis.call === null && crisis.sms === null && helplineUrl !== null ? (
          <Button
            testID={TEST_IDS.help.findHelpline}
            variant="secondary"
            icon="external"
            label={copy.actions.find_helpline}
            onPress={() => openLink(helplineUrl)}
          />
        ) : null}
      </View>

      {/* 4. The alcohol helpline, or [Find a service]. */}
      <View style={{ gap: theme.spacing.sm }}>
        {alcohol.entry !== null ? <HelplineRow kind="alcohol_helpline" entry={alcohol.entry} /> : null}
        {alcohol.call !== null ? (
          <DialButton
            how="call"
            testID={TEST_IDS.help.alcoholHelpline}
            variant="secondary"
            number={alcohol.call}
            label={fillTarget(copy.actions.call, alcohol.text)}
          />
        ) : serviceUrl !== null ? (
          <Button
            testID={TEST_IDS.help.findService}
            variant="secondary"
            icon="external"
            label={copy.actions.find_service}
            onPress={() => openLink(serviceUrl)}
          />
        ) : null}
      </View>

      {/* 5. The support person, or [Add a person] where the gate allows the People screen. */}
      {personButtons.length > 0 ? (
        <View style={{ gap: theme.spacing.sm }}>{personButtons}</View>
      ) : isCardActionAvailable('add_person', gate) ? (
        <Button
          testID={TEST_IDS.help.addPerson}
          variant="secondary"
          icon="person"
          label={copy.actions.add_person}
          onPress={() => navigation.push(ROUTES.kitPeople())}
        />
      ) : null}

      {linkFailed ? (
        <AppText weight="bold" accessibilityLiveRegion="polite">
          {copy.help.dialLocalEmergency}
        </AppText>
      ) : null}

      {/* Always shown, whatever the region (10.11). */}
      <AppText testID={TEST_IDS.help.anywhereLine} weight="medium">
        {copy.help.anywhere}
      </AppText>

      <Divider />

      <View>
        <ListRow testID={TEST_IDS.help.regionSwitcher} title={copy.help.regionSwitcher} value={countryName(region.country)} onPress={() => setView('regions')} />
        {isAvailableAtGate(HELP_ROW_GATES.bodyCheck, gate) ? (
          <ListRow testID={TEST_IDS.help.bodyCheck} title={copy.help.bodyCheck} onPress={() => navigation.push(ROUTES.bodyCheck('help'))} />
        ) : null}
        {isAvailableAtGate(HELP_ROW_GATES.retakeSafetyCheck, gate) ? (
          <ListRow testID={TEST_IDS.help.retakeSafetyCheck} title={copy.help.retakeSafetyCheck} onPress={() => navigation.push(ROUTES.settings.safetyCheck)} />
        ) : null}
        {isAvailableAtGate(HELP_ROW_GATES.reportProblem, gate) ? (
          <ListRow testID={TEST_IDS.help.reportProblem} title={copy.help.reportProblem} onPress={() => navigation.push(ROUTES.settings.aboutReport)} />
        ) : null}
      </View>

      {/* True of this sheet too. No test id: `safety-card-last-line` belongs to the cards, and a card may be on screen under the sheet. */}
      <Small>{copy.safetyCard.lastLine}</Small>
    </View>
  );
}
