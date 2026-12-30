import { useOffline } from '@/hooks/use-offline';
import { useRouter } from 'expo-router';
import { Drawer, DrawerContent, useDrawerStatus, type DrawerContentComponentProps } from 'expo-router/drawer';
import { useEffect } from 'react';
import { StyleSheet, Text, View, useColorScheme } from 'react-native';

import { useGroupDirectory } from '@/components/groups/group-directory';
import { ActionIcon } from '@/components/icons/action-icon';
import { DrawerIcon } from '@/components/icons/drawer-icon';
import { useLanguage } from '@/hooks/use-language';

function BudgetDrawerContent(props: DrawerContentComponentProps) {
  const drawerStatus = useDrawerStatus();
  const offline = useOffline();
  const { refresh } = useGroupDirectory();
  useEffect(() => {
    if (drawerStatus === 'open' && !offline) void refresh();
  }, [drawerStatus, offline, refresh]);
  return <DrawerContent {...props} />;
}

export default function BudgetDrawerLayout() {
  const offline = useOffline();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const { translations } = useLanguage();
  const { inboxCount } = useGroupDirectory();

  return (
    <Drawer
      screenListeners={({ route, navigation }) => ({
        drawerItemPress: event => {
          const name = route.name;
          if (name === 'groups' && offline) {
            event.preventDefault();
            return;
          }
          // Never dispatch from an unfocused, preloaded child. Changing the
          // drawer route closes the drawer. Reselecting the same item does not.
          event.preventDefault();
          if (navigation.isFocused()) navigation.closeDrawer();
          switch (name) {
            case 'index': router.navigate('/'); break;
            case 'accounts': router.navigate('/accounts'); break;
            case 'categories': router.navigate('/categories'); break;
            case 'exchange-rates': router.navigate('/exchange-rates/rates'); break;
            case 'settings': router.navigate('/settings'); break;
            case 'analytics': router.navigate({ pathname: '/analytics/overview', params: { fromGroup: '' } }); break;
            case 'groups': router.navigate('/groups'); break;
          }
        },
      })}
      drawerContent={(props) => <BudgetDrawerContent {...props} />}
      screenOptions={{
        drawerLabelStyle: { fontSize: 18, fontWeight: '500' },
        drawerItemStyle: { minHeight: 56, borderRadius: 14, marginHorizontal: 12, marginVertical: 4 },
        drawerActiveTintColor: colorScheme === 'dark' ? '#A9BAFF' : '#365CB8',
        drawerInactiveTintColor: colorScheme === 'dark' ? '#DFE6F8' : '#273142',
        drawerActiveBackgroundColor: colorScheme === 'dark' ? '#26334C' : '#E7EDFC',
      }}
    >
      <Drawer.Screen
        name="index"
        options={{
          drawerLabel: translations.navigation.home,
          drawerIcon: ({ color }) => <DrawerIcon name="home" color={color} />,
          title: translations.navigation.home,
          headerShown: false,
          lazy: false,
        }}
      />

      <Drawer.Screen
        name="accounts"
        options={{
          drawerLabel: translations.navigation.accounts,
          drawerIcon: ({ color }) => <DrawerIcon name="accounts" color={color} />,
          title: translations.navigation.accounts,
          headerShown: false,
          lazy: false,
        }}
      />

      <Drawer.Screen
        name="categories"
        options={{
          drawerLabel: translations.navigation.categories,
          drawerIcon: ({ color }) => <DrawerIcon name="categories" color={color} />,
          title: translations.navigation.categories,
          headerShown: false,
          lazy: false,
        }}
      />

      <Drawer.Screen
        name="exchange-rates"
        options={{
          drawerLabel: translations.navigation.exchangeRates,
          drawerIcon: ({ color }) => <DrawerIcon name="exchange" color={color} />,
          title: translations.navigation.exchangeRates,
          headerShown: false,
          lazy: false,
        }}
      />

      <Drawer.Screen
        name="analytics"
        options={{
          lazy: false,
          drawerLabel: translations.navigation.analytics,
          drawerIcon: ({ color }) => <DrawerIcon name="analytics" color={color} />,
          title: translations.navigation.analytics,
          headerShown: false,
        }}
      />

      <Drawer.Screen
        name="groups"
        options={{
          lazy: false,
          popToTopOnBlur: true,
          drawerLabel: ({ color }) => (
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ flex: 1, color, fontSize: 18, fontWeight: '500', opacity: offline ? 0.45 : 1 }}>{translations.groups.title}</Text>
              {inboxCount > 0 && (
                <View style={styles.invitationStatus}>
                  <View style={[styles.invitationBadge, {
                    backgroundColor: colorScheme === 'dark' ? '#38485E' : '#EDF2FA',
                    borderColor: colorScheme === 'dark' ? '#61708A' : '#CFD9E7',
                  }]}>
                    <Text style={[styles.invitationCount, { color: colorScheme === 'dark' ? '#F4F7FF' : '#273142' }]}>
                      {inboxCount}
                    </Text>
                  </View>
                  <ActionIcon name="envelope" color={typeof color === "string" ? color : "#61708A"} size={16} />
                </View>
              )}
              {offline && (
                <View accessible accessibilityLabel={translations.synchronization.status.offline}>
                  <ActionIcon name="wifiOff" color={typeof color === 'string' ? color : '#61708A'} size={20} />
                </View>
              )}
            </View>
          ),
          drawerIcon: ({ color }) => <View style={{ opacity: offline ? 0.45 : 1 }}><DrawerIcon name="groups" color={color} /></View>,
          title: translations.groups.title,
          headerShown: false,
        }}
      />

      <Drawer.Screen
        name="settings"
        options={{
          drawerLabel: translations.navigation.settings,
          drawerIcon: ({ color }) => <DrawerIcon name="settings" color={color} />,
          title: translations.navigation.settings,
          headerShown: false,
          lazy: false,
        }}
      />
    </Drawer>
  );
}

const styles = StyleSheet.create({
  invitationStatus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  invitationBadge: {
    minWidth: 24,
    minHeight: 24,
    paddingHorizontal: 5,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  invitationCount: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
