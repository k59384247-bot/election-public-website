import type { Metadata } from 'next';
import { PublicLiveVotesPage } from '@/features/voting/components/PublicLiveVotesPage';
import '@/app/elections/[electionId]/vote/vote.css';

export const metadata: Metadata = { title: 'Live election votes' };

export default function LiveVotesPage() {
  return <PublicLiveVotesPage />;
}
