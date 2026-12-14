// GIFT-1: an extra line on the thank-you pages when the order bought a
// gift certificate (the checkout adds ?gift=1 to the return address).

export default function GiftSuccessNote({ show, className }: { show: boolean; className: string }) {
  if (!show) return null;
  return (
    <p className={className}>
      Your gift certificate is on its way too: emailed ones arrive within minutes (or on the date you chose), and
      we&rsquo;ve sent you a confirmation. Only the recipient gets the code.
    </p>
  );
}
