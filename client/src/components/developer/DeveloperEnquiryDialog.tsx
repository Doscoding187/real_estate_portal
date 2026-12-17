import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { createLeadCaptureRequestId, publicLeadConsent } from '@/lib/leadCapture';
import { trpc } from '@/lib/trpc';

/**
 * Customer-facing outcome copy: lead *capture* (saved into custody) must
 * never be represented as email *delivery* when the authority reports the
 * notification was not delivered.
 */
export function enquiryOutcomeMessage(result: unknown, publisherName: string): string {
  const delivered = (result as { delivered?: unknown } | null)?.delivered === true;
  return delivered
    ? `Your enquiry has been sent to ${publisherName}.`
    : `Your enquiry has been received and saved for ${publisherName}. The team will follow up shortly.`;
}

/**
 * Company-level enquiry for a developer profile. Routes through the existing
 * publisher lead custody (`cataloguePublisher.captureLead`) with the
 * publisher's identity — no development/unit context is fabricated.
 */
export function DeveloperEnquiryDialog({
  open,
  onOpenChange,
  cataloguePublisherId,
  publisherName,
  initialMessage = '',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cataloguePublisherId: number;
  publisherName: string;
  /** Optional topic preset (parent remounts per topic via key). */
  initialMessage?: string;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState(initialMessage);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [captureRequestId, setCaptureRequestId] = useState(() => createLeadCaptureRequestId());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const mutation = trpc.cataloguePublisher.captureLead.useMutation({
    onSuccess: result => {
      toast.success(enquiryOutcomeMessage(result, publisherName));
      onOpenChange(false);
      setCaptureRequestId(createLeadCaptureRequestId());
    },
    onError: () => {
      toast.error('We could not send your enquiry. Please try again.');
      setCaptureRequestId(createLeadCaptureRequestId());
    },
  });

  const submit = () => {
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Name is required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      nextErrors.email = 'Valid email is required';
    if (phone.trim().length < 7) nextErrors.phone = 'Please enter your phone number.';
    if (!consentAccepted) nextErrors.consent = 'Consent is required before submitting.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    mutation.mutate({
      cataloguePublisherId,
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      message: message.trim() || undefined,
      website: honeypot || undefined,
      sourceSurface: 'developer_profile',
      leadSource: 'developer_profile',
      referrerUrl: typeof window !== 'undefined' ? window.location.href : undefined,
      captureRequestId,
      consent: publicLeadConsent('developer_profile_enquiry'),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enquire about {publisherName}</DialogTitle>
          <DialogDescription>
            Send a message to the {publisherName} team. Your enquiry is routed to them by Property
            Listify.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label htmlFor="developer-enquiry-name" className="mb-1.5 block text-sm font-semibold">
              Your name
            </label>
            <Input
              id="developer-enquiry-name"
              value={name}
              onChange={event => setName(event.target.value)}
              maxLength={120}
              autoComplete="name"
            />
            {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="developer-enquiry-email"
                className="mb-1.5 block text-sm font-semibold"
              >
                Email
              </label>
              <Input
                id="developer-enquiry-email"
                type="email"
                value={email}
                onChange={event => setEmail(event.target.value)}
                maxLength={320}
                autoComplete="email"
              />
              {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
            </div>
            <div>
              <label
                htmlFor="developer-enquiry-phone"
                className="mb-1.5 block text-sm font-semibold"
              >
                Phone
              </label>
              <Input
                id="developer-enquiry-phone"
                type="tel"
                value={phone}
                onChange={event => setPhone(event.target.value)}
                maxLength={40}
                autoComplete="tel"
              />
              {errors.phone && <p className="mt-1 text-xs text-red-600">{errors.phone}</p>}
            </div>
          </div>
          <div>
            <label
              htmlFor="developer-enquiry-message"
              className="mb-1.5 block text-sm font-semibold"
            >
              Message <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <Textarea
              id="developer-enquiry-message"
              value={message}
              onChange={event => setMessage(event.target.value)}
              maxLength={2000}
              rows={4}
            />
          </div>
          <input
            type="text"
            name="website"
            value={honeypot}
            onChange={event => setHoneypot(event.target.value)}
            className="hidden"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
          />
          <label className="flex items-start gap-2 text-sm text-slate-600">
            <input
              id="developer-enquiry-consent"
              type="checkbox"
              checked={consentAccepted}
              onChange={event => setConsentAccepted(event.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>I agree to Property Listify passing my details to {publisherName}.</span>
          </label>
          {errors.consent && <p className="text-xs text-red-600">{errors.consent}</p>}
          <Button
            type="button"
            className="min-h-[44px] w-full"
            disabled={mutation.isPending}
            onClick={submit}
          >
            {mutation.isPending ? 'Sending…' : `Send enquiry to ${publisherName}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
