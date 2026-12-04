import { StyleSheet } from 'react-native';
import { fonts } from '../../theme/themes';
import { PAGE_MAX_WIDTH } from '../../components/PageHeader';

export const auditPageStyles = StyleSheet.create({
  scroll: { width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 24, paddingBottom: 40 },
  card: { marginBottom: 16, gap: 10 },
  cardTitle: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  cardSub: { fontFamily: fonts.body, fontSize: 13, marginTop: -6 },
  empty: { fontFamily: fonts.body, fontSize: 14, textAlign: 'center', paddingVertical: 12 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 16 },
  headCell: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  cell: { fontFamily: fonts.body, fontSize: 13.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, paddingHorizontal: 6, borderBottomWidth: 1 },
});
