// JS Tabs (not native tabs) with a custom tab bar: Home · Journey · [centre action] · Talk · You.
import { type Href, router } from 'expo-router';
import { type BottomTabBarProps, Tabs } from 'expo-router/js-tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';

const FLOW = '/dev/spike-nav/flow' as Href;

function SpikeTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const tabs = state.routes.map((route, index) => {
    const focused = index === state.index;
    const { options } = descriptors[route.key];
    const onPress = () => {
      const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
      if (!focused && !event.defaultPrevented) navigateToTab(route.key);
    };
    return (
      <Pressable
        key={route.key}
        testID={`tab-${route.name}`}
        role="tab"
        aria-selected={focused}
        onPress={onPress}
        style={styles.tab}
      >
        <Text style={[styles.tabText, focused && styles.tabTextOn]}>{options.title ?? route.name}</Text>
      </Pressable>
    );
  });
  const centre = (
    <Pressable key="centre" testID="tab-centre" role="button" onPress={() => router.push(FLOW)} style={styles.centre}>
      <Text style={styles.centreText}>I need a moment</Text>
    </Pressable>
  );
  const middle = Math.ceil(tabs.length / 2);
  return (
    <View testID="spike-tab-bar" role="tablist" style={[styles.bar, { paddingBottom: insets.bottom }]}>
      {[...tabs.slice(0, middle), centre, ...tabs.slice(middle)]}
    </View>
  );
}

export default function SpikeTabsLayout() {
  return (
    <Tabs tabBar={(props) => <SpikeTabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="journey" options={{ title: 'Journey' }} />
      <Tabs.Screen name="talk" options={{ title: 'Talk' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#D9D4CA' },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 15, lineHeight: 21, color: '#5A5F6E' },
  tabTextOn: { color: '#1F6F6B', fontWeight: '700' },
  centre: { minHeight: 48, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#6B3FA0', alignItems: 'center', justifyContent: 'center' },
  centreText: { fontSize: 15, lineHeight: 21, color: '#FFFFFF' },
});
