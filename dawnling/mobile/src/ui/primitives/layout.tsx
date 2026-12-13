// Layout primitives: stacks with token gaps, a card, a hairline, a section header and the scrolling screen body.
import type { ReactElement, ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import type { spacing } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';
import { AppText, Small } from './AppText';

export type Gap = keyof typeof spacing;

/** The widest a column of content gets, so a tablet or a desktop browser still reads like a phone. */
export const CONTENT_MAX_WIDTH = 560;

export interface StackProps {
  children: ReactNode;
  /** Token name of the gap between children. Default 'md'. */
  gap?: Gap;
  align?: ViewStyle['alignItems'];
  justify?: ViewStyle['justifyContent'];
  wrap?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Children top to bottom. */
export function VStack({ children, gap = 'md', align, justify, testID, style }: StackProps): ReactElement {
  const theme = useTheme();
  return (
    <View testID={testID} style={[{ gap: theme.spacing[gap], alignItems: align, justifyContent: justify }, style]}>
      {children}
    </View>
  );
}

/** Children left to right; `wrap` lets a row of chips flow onto more lines at large text. */
export function HStack({ children, gap = 'sm', align = 'center', justify, wrap = false, testID, style }: StackProps): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={[{ flexDirection: 'row', gap: theme.spacing[gap], alignItems: align, justifyContent: justify, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}
    >
      {children}
    </View>
  );
}

export interface CardProps {
  children: ReactNode;
  testID?: string;
  /** Token name of the inner padding. Default 'lg'. */
  padding?: Gap;
  gap?: Gap;
  style?: StyleProp<ViewStyle>;
}

/** A raised surface for ordinary content. Safety content uses `SafetyCard`, which looks deliberately different. */
export function Card({ children, testID, padding = 'lg', gap = 'md', style }: CardProps): ReactElement {
  const theme = useTheme();
  return (
    <View
      testID={testID}
      style={[
        {
          backgroundColor: theme.colors.surface,
          borderRadius: theme.radii.lg,
          padding: theme.spacing[padding],
          gap: theme.spacing[gap],
          borderWidth: 1,
          borderColor: theme.derived.divider,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/** A decorative hairline. */
export function Divider(): ReactElement {
  const theme = useTheme();
  return <View aria-hidden style={{ height: 1, alignSelf: 'stretch', backgroundColor: theme.derived.divider }} />;
}

export interface SectionHeaderProps {
  title: string;
  /** A secondary line under the title. */
  detail?: string;
  testID?: string;
}

/** The heading of a group of rows. */
export function SectionHeader({ title, detail, testID }: SectionHeaderProps): ReactElement {
  return (
    <View testID={testID}>
      <AppText variant="title" header>
        {title}
      </AppText>
      {detail ? <Small>{detail}</Small> : null}
    </View>
  );
}

export interface ScreenBodyProps {
  children: ReactNode;
  /** false: a plain column (the screen manages its own scrolling, e.g. Talk's message list). Default true. */
  scroll?: boolean;
  gap?: Gap;
  /** Extra space under the last child, on top of the standard padding (e.g. a bottom safe-area inset). */
  bottomSpace?: number;
  testID?: string;
}

/**
 * The body of a screen: padded, one column, scrolling. Layouts scroll rather than clip when the text is
 * scaled to 200% (12.8 rule 5), taps on buttons work while the keyboard is up, and on iOS (which never
 * resizes for the keyboard) the list makes room for it and brings the field being typed in above it.
 */
export function ScreenBody({ children, scroll = true, gap = 'lg', bottomSpace = 0, testID }: ScreenBodyProps): ReactElement {
  const theme = useTheme();
  const column: ViewStyle = {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xl + bottomSpace,
    gap: theme.spacing[gap],
  };
  if (!scroll) {
    return (
      <View testID={testID} style={[column, { flex: 1 }]}>
        {children}
      </View>
    );
  }
  return (
    <ScrollView
      testID={testID}
      style={{ flex: 1 }}
      contentContainerStyle={[column, { flexGrow: 1 }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {children}
    </ScrollView>
  );
}
