import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { api } from '@/lib/api';
import { evenSplit, naira, parseNaira } from '@/lib/money';
import { refreshMoney } from '@/lib/query';
import { useSession } from '@/lib/session';
import { Button, Field, Leader, Notice, Rule, Screen, Section, SheetHeader, Txt } from '@/ui/kit';
import { usePalette } from '@/ui/theme';

interface Person { key: string; label: string; tag?: string; custom?: string }
interface Item { key: string; name: string; amountKobo: number }

let seq = 0;
const k = () => String(++seq);

export default function NewBasket() {
  const c = usePalette();
  const { user } = useSession();
  const [title, setTitle] = useState('');
  const [totalText, setTotalText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [people, setPeople] = useState<Person[]>(() => [{ key: k(), label: 'You', tag: user?.tag }]);
  const [who, setWho] = useState('');
  const [looking, setLooking] = useState(false);
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const total = items.length ? items.reduce((n, i) => n + i.amountKobo, 0) : parseNaira(totalText) ?? 0;
  const even = evenSplit(total, people.length);
  const amounts = people.map((p, i) => (custom ? parseNaira(p.custom ?? '') ?? 0 : even[i] ?? 0));
  const assigned = amounts.reduce((a, b) => a + b, 0);
  const gap = total - assigned;

  function addItem() {
    const price = parseNaira(itemPrice);
    if (!itemName.trim() || !price) return;
    setItems((x) => [...x, { key: k(), name: itemName.trim(), amountKobo: price }]);
    setItemName('');
    setItemPrice('');
  }

  async function addPerson() {
    const raw = who.trim();
    if (!raw) return;
    setError(null);
    if (raw.startsWith('@')) {
      if (people.some((p) => p.tag?.toLowerCase() === raw.toLowerCase())) return setError(`${raw} is already in.`);
      setLooking(true);
      try {
        const u = await api.findUser(raw);
        setPeople((x) => [...x, { key: k(), label: u.fullName.split(' ')[0]!, tag: u.tag }]);
        setWho('');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLooking(false);
      }
    } else {
      setPeople((x) => [...x, { key: k(), label: raw }]);
      setWho('');
    }
  }

  const problem = useMemo(() => {
    if (title.trim().length < 2) return 'Name the basket';
    if (!total) return 'Add the total';
    if (people.length < 2) return 'Add who you’re splitting with';
    if (amounts.some((a) => a <= 0)) return 'Everyone needs an amount';
    if (gap !== 0) return gap > 0 ? `${naira(gap)} not yet shared out` : `${naira(-gap)} too much`;
    return null;
  }, [title, total, people.length, amounts, gap]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const b = await api.createBasket({
        title: title.trim(),
        totalKobo: total,
        items: items.map(({ name, amountKobo }) => ({ name, amountKobo })),
        shares: people.map((p, i) => ({ label: p.label === 'You' ? user!.fullName.split(' ')[0]! : p.label, tag: p.tag, amountKobo: amounts[i]! })),
      });
      await refreshMoney();
      router.dismiss();
      router.push(`/basket/${b.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Screen footer={<Button title={problem ?? `Create basket · ${naira(total)}`} disabled={!!problem} loading={busy} onPress={create} />}>
      <SheetHeader title="New basket" onClose={() => router.back()} />
      <Field label="What are you buying?" value={title} onChangeText={setTitle} placeholder="December rice + oil" autoFocus maxLength={80} />

      <Section label="Items" right={<Txt v="small" color={c.faint}>Optional</Txt>}>
        {items.map((it) => (
          <View key={it.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}><Leader left={it.name} right={naira(it.amountKobo)} /></View>
            <Pressable hitSlop={10} onPress={() => setItems((x) => x.filter((y) => y.key !== it.key))} style={{ paddingLeft: 12 }}>
              <Txt v="small" color={c.faint}>Remove</Txt>
            </Pressable>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 4 }}>
          <TextInput value={itemName} onChangeText={setItemName} placeholder="50kg rice" placeholderTextColor={c.faint} style={{ flex: 1.4, fontSize: 16, color: c.ink, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.rule }} />
          <TextInput value={itemPrice} onChangeText={(t) => setItemPrice(t.replace(/[^\d.,]/g, ''))} placeholder="₦ price" placeholderTextColor={c.faint} keyboardType="decimal-pad" onSubmitEditing={addItem} style={{ flex: 1, fontSize: 16, color: c.ink, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.rule }} />
          <Button title="Add" kind="outline" small onPress={addItem} disabled={!itemName.trim() || !parseNaira(itemPrice)} />
        </View>
      </Section>

      {items.length ? (
        <View style={{ marginTop: 14 }}>
          <Rule style={{ marginBottom: 4 }} />
          <Leader left="Total" right={naira(total)} strong />
        </View>
      ) : (
        <Field label="Total" big value={totalText} onChangeText={(t) => setTotalText(t.replace(/[^\d.,]/g, ''))} keyboardType="decimal-pad" placeholder="₦0" hint="Or list the items above and we’ll add them up." />
      )}

      <Section
        label={`People · ${people.length}`}
        right={
          <Pressable onPress={() => setCustom((x) => !x)} hitSlop={10}>
            <Txt v="small" color={c.green} style={{ fontWeight: '600' }}>{custom ? 'Split evenly' : 'Set amounts'}</Txt>
          </Pressable>
        }
      >
        {people.map((p, i) => (
          <View key={p.key}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Txt v="body" style={{ fontWeight: '500' }}>{p.label}</Txt>
                <Txt v="small">{p.tag ?? 'Anyone with the code can take this'}</Txt>
              </View>
              {custom ? (
                <TextInput
                  value={p.custom ?? ''}
                  onChangeText={(t) => setPeople((x) => x.map((y) => (y.key === p.key ? { ...y, custom: t.replace(/[^\d.,]/g, '') } : y)))}
                  placeholder={naira(even[i] ?? 0)}
                  placeholderTextColor={c.faint}
                  keyboardType="decimal-pad"
                  style={{ minWidth: 100, textAlign: 'right', fontSize: 16, color: c.ink, borderBottomWidth: 1, borderBottomColor: c.rule, paddingVertical: 6 }}
                />
              ) : (
                <Txt v="body" style={{ fontVariant: ['tabular-nums'] }}>{naira(amounts[i] ?? 0)}</Txt>
              )}
              {i > 0 ? (
                <Pressable hitSlop={10} onPress={() => setPeople((x) => x.filter((y) => y.key !== p.key))}>
                  <Txt v="small" color={c.faint}>Remove</Txt>
                </Pressable>
              ) : <View style={{ width: 52 }} />}
            </View>
            <Rule />
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: 8 }}>
          <TextInput
            value={who}
            onChangeText={setWho}
            placeholder="Name, or @tag if they’re on SplitIt"
            placeholderTextColor={c.faint}
            autoCapitalize="words"
            autoCorrect={false}
            onSubmitEditing={addPerson}
            returnKeyType="done"
            style={{ flex: 1, fontSize: 16, color: c.ink, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.rule }}
          />
          <Button title="Add" kind="outline" small loading={looking} onPress={addPerson} disabled={!who.trim()} />
        </View>
        {custom && total ? (
          <Txt v="small" color={gap === 0 ? c.green : c.amber} style={{ marginTop: 12 }}>
            {gap === 0 ? 'Shares add up to the total.' : gap > 0 ? `${naira(gap)} still to share out` : `${naira(-gap)} more than the total`}
          </Txt>
        ) : null}
      </Section>
      {error ? <Notice>{error}</Notice> : null}
    </Screen>
  );
}
