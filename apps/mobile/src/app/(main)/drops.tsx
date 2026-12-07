import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '~/theme';
import { HushButton, EmptyState, ErrorState, LoadingSkeleton, VoiceMessageCard } from '~/components';
import { useDrops } from '~/hooks/useDrops';

type Filter = 'all' | 'unread' | 'sent';

export default function DropsScreen(): React.ReactElement {
  const theme = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const { drops, status, error } = useDrops(filter === 'unread' ? 'unread' : 'all');

  const filtered = useMemo(() => {
    if (!query.trim()) return drops;
    const needle = query.trim().toLowerCase();
    return drops.filter((drop) => drop.senderDisplayName?.toLowerCase().includes(needle));
  }, [drops, query]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: 16, gap: 10 }}>
      <Text accessibilityRole="header" style={{ ...theme.typography.title, color: theme.colors.textPrimary }}>
        drops
      </Text>

      <TextInput
        accessibilityLabel="search drops"
        placeholder="search"
        placeholderTextColor={theme.colors.textSecondary}
        value={query}
        onChangeText={setQuery}
        style={[
          styles.input,
          { borderColor: theme.colors.border, color: theme.colors.textPrimary, backgroundColor: theme.colors.surface },
        ]}
      />

      <View style={styles.filters}>
        {(['all', 'unread', 'sent'] as Filter[]).map((option) => (
          <HushButton
            key={option}
            label={option}
            onPress={() => setFilter(option)}
            variant={filter === option ? 'primary' : 'ghost'}
            size="sm"
            haptic={false}
          />
        ))}
      </View>

      {status === 'pending' ? (
        <View style={styles.stack}>
          <LoadingSkeleton width="100%" height={88} />
          <LoadingSkeleton width="100%" height={88} />
          <LoadingSkeleton width="100%" height={88} />
        </View>
      ) : error ? (
        <ErrorState message="we could not load your drops." onRetry={() => undefined} offline />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="no drops yet"
          message="When someone sends you a voice message it shows up here. Send one to get started."
          actionLabel="new drop"
          onAction={() => router.push('/conversation/new')}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <VoiceMessageCard
              message={item.message}
              senderName={item.senderDisplayName ?? 'unknown'}
              senderAvatarUrl={item.senderAvatarUrl}
              verified={item.verified}
              outgoing={item.direction === 'out'}
              onReply={() => router.push(`/conversation/${item.conversationId}`)}
              onReact={() => undefined}
            />
          )}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          contentContainerStyle={{ paddingBottom: 30 }}
        />
      )}

      <HushButton
        label="record a drop"
        onPress={() => router.push('/conversation/new')}
        testID="drops-record"
      />
      {status === 'ready' && filtered.length > 0 ? (
        <Text style={{ ...theme.typography.caption, color: theme.colors.textSecondary }}>
          tap a drop to open the conversation
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 48 },
  filters: { flexDirection: 'row', gap: 8 },
  stack: { gap: 10 },
});