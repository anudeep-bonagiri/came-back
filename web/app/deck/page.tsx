// The deck: /deck. Right arrow, space or a click goes on, left goes back, F is full screen, #5 opens slide 5.
// /deck?print=1 lays every slide out for a PDF. Every number on it is in README.md or web/public/data/heat.json.
import type { Metadata } from 'next';
import { Deck } from './deck';
import './deck.css';

export const metadata: Metadata = {
  title: 'Came Back: the deck',
  robots: { index: false },
};

export default function DeckPage() {
  return <Deck />;
}
