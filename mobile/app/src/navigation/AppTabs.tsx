import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { UserRole } from "../AppShell";
import { WorkspaceSwitcherModal } from "../components/WorkspaceSwitcherModal";
import { CapabilitySetupPayload, CapabilitySetupScreen } from "../components/CapabilitySetupScreen";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { api } from "../services/api";
import { UserSummary } from "../services/api/types";
import { BottomTabBar } from "../components/BottomTabBar";
import { BookingsScreen } from "../screens/BookingsScreen";
import { AccountHomeScreen } from "../screens/AccountHomeScreen";
import { DiscoveryScreen } from "../screens/DiscoveryScreen";
import { GigsScreen } from "../screens/GigsScreen";
import { MessagesScreen } from "../screens/MessagesScreen";
import { ProfileScreen } from "../screens/ProfileScreen";
import { WalletScreen } from "../screens/WalletScreen";

export type TabKey = "discover" | "gigs" | "messages" | "bookings" | "profile";

type AppTabsProps = {
  role: UserRole | null;
  capabilities: Array<"talent" | "organizer">;
  currentUser: UserSummary;
  token: string;
  onRoleChange: (role: UserRole) => void;
  onCapabilityAdded: (user: UserSummary) => void;
  onUserUpdated: (user: UserSummary) => void;
  onExit: () => void;
  onSignOut: () => void;
};

export function AppTabs({ role, capabilities, currentUser, token, onRoleChange, onCapabilityAdded, onUserUpdated, onExit, onSignOut }: AppTabsProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("discover");
  const [focusedConversationId, setFocusedConversationId] = useState<string | null>(null);
  const [focusedBookingId, setFocusedBookingId] = useState<string | null>(null);
  const [focusedGigId, setFocusedGigId] = useState<string | null>(null);
  const [workspaceSwitcherOpen, setWorkspaceSwitcherOpen] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [creatingCapability, setCreatingCapability] = useState<"talent" | "organizer" | null>(null);
  const [capabilitySetup, setCapabilitySetup] = useState<"talent" | "organizer" | null>(null);
  const [walletOpen, setWalletOpen] = useState(false);
  const [stackedDetailOpen, setStackedDetailOpen] = useState(false);
  const marketplace = useMarketplaceData(token);
  const capabilitySetupOpen = Boolean(capabilitySetup);
  const bookingAttentionCount = marketplace.bookings.filter((booking) =>
    role === "talent" ? ["pending", "countered"].includes(booking.status) : role === "client" ? ["awaiting_deposit"].includes(booking.status) : false,
  ).length;
  const messageUnreadCount = marketplace.conversations.filter(
    (conversation) =>
      conversation.last_message &&
      !conversation.last_message.read_at &&
      conversation.last_message.sender_id !== currentUser.id,
  ).length;

  useEffect(() => {
    setActiveTab("discover");
    setWalletOpen(false);
    setStackedDetailOpen(false);
  }, [role]);

  function handleCapabilityAdded(user: UserSummary) {
    onCapabilityAdded(user);
    void marketplace.refresh();
  }

  async function handleCreateCapability(capability: "talent" | "organizer", payload: CapabilitySetupPayload) {
    setCreatingCapability(capability);
    setWorkspaceError(null);
    try {
      const nextUser = await api.addCapability(token, capability, payload);
      handleCapabilityAdded(nextUser);
      setCapabilitySetup(null);
      setWorkspaceSwitcherOpen(false);
    } catch (caught) {
      setWorkspaceError(caught instanceof Error ? caught.message : "Unable to create this workspace.");
    } finally {
      setCreatingCapability(null);
    }
  }

  const sharedProps = {
    role,
    capabilities,
        currentUser,
        token,
    onRoleChange,
    onCapabilityAdded: handleCapabilityAdded,
    onUserUpdated,
    onExit,
    onSignOut,
    onNavigateTab: setActiveTab,
    onWorkspacePress: () => {
      setWorkspaceError(null);
      setWorkspaceSwitcherOpen(true);
    },
    onOpenWallet: () => setWalletOpen(true),
    onStackedDetailChange: setStackedDetailOpen,
    focusedConversationId,
    setFocusedConversationId,
    focusedBookingId,
    setFocusedBookingId,
    focusedGigId,
    setFocusedGigId,
    onOpenGig: (gigId: string) => {
      setFocusedGigId(gigId);
      setActiveTab("gigs");
    },
    onOpenBooking: (bookingId: string) => {
      setFocusedBookingId(bookingId);
      setActiveTab("bookings");
    },
    onOpenConversation: (conversationId: string) => {
      setFocusedConversationId(conversationId);
      setActiveTab("messages");
    },
    marketplace,
  };
  const roleProps = { ...sharedProps, role: role as UserRole };

  return (
    <View style={styles.container}>
      {walletOpen && role ? <WalletScreen role={role} token={token} onBack={() => setWalletOpen(false)} /> : null}
      {capabilitySetupOpen ? (
        <CapabilitySetupScreen
          capability={capabilitySetup as "talent" | "organizer"}
          categories={marketplace.categories}
          submitting={Boolean(creatingCapability)}
          error={workspaceError}
          onBack={() => {
            if (!creatingCapability) {
              setCapabilitySetup(null);
              setWorkspaceError(null);
            }
          }}
          onSubmit={(payload) => {
            if (capabilitySetup) void handleCreateCapability(capabilitySetup, payload);
          }}
        />
      ) : null}
      {!capabilitySetupOpen && !walletOpen && !role ? (
        activeTab === "profile" ? (
          <ProfileScreen {...sharedProps} />
        ) : (
          <AccountHomeScreen
            activeTab={activeTab}
            capabilities={capabilities}
            currentUser={currentUser}
            marketplace={marketplace}
            onCreateCapability={(capability) => {
              setWorkspaceError(null);
              setCapabilitySetup(capability);
            }}
            onOpenProfile={() => setActiveTab("profile")}
            onWorkspacePress={() => {
              setWorkspaceError(null);
              setWorkspaceSwitcherOpen(true);
            }}
          />
        )
      ) : null}
      {!capabilitySetupOpen && !walletOpen && role && activeTab === "discover" ? <DiscoveryScreen {...roleProps} /> : null}
      {!capabilitySetupOpen && !walletOpen && role && activeTab === "gigs" ? <GigsScreen {...roleProps} /> : null}
      {!capabilitySetupOpen && !walletOpen && role && activeTab === "messages" ? <MessagesScreen {...roleProps} /> : null}
      {!capabilitySetupOpen && !walletOpen && role && activeTab === "bookings" ? <BookingsScreen {...roleProps} /> : null}
      {!capabilitySetupOpen && !walletOpen && role && activeTab === "profile" ? <ProfileScreen {...sharedProps} /> : null}
      {!capabilitySetupOpen && !walletOpen && !stackedDetailOpen ? <BottomTabBar
        role={role}
        activeTab={activeTab}
        onTabPress={setActiveTab}
        badges={{
          messages: messageUnreadCount,
          bookings: bookingAttentionCount,
        }}
      /> : null}
      {!capabilitySetupOpen ? <WorkspaceSwitcherModal
        visible={workspaceSwitcherOpen}
        role={role}
        capabilities={capabilities}
        creatingCapability={creatingCapability}
        error={workspaceError}
        onClose={() => setWorkspaceSwitcherOpen(false)}
        onSelectRole={(nextRole) => {
          onRoleChange(nextRole);
          setWorkspaceSwitcherOpen(false);
        }}
        onCreateCapability={(capability) => {
          setWorkspaceError(null);
          setWorkspaceSwitcherOpen(false);
          setCapabilitySetup(capability);
        }}
      /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "transparent",
  },
});
