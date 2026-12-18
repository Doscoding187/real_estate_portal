import { useEffect, useId, useState } from 'react';
import { CheckCircle2, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  createLeadCaptureRequestId,
  publicLeadCaptureAcknowledgement,
  publicLeadConsent,
} from '@/lib/leadCapture';
import { trpc } from '@/lib/trpc';
import { agentProfilePhoneError } from '@shared/agentProfilePhone';
import type { AgencyEnquiryIntent } from '@/lib/agencyMicrosite';

type AgencyProfileEnquiryDialogProps = {
  agencyId: number;
  agencyName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted?: () => void;
  presentation?: 'dialog' | 'inline';
  initialMessage?: string;
  initialIntent?: AgencyEnquiryIntent;
  sourceSurface?: string;
  leadSource?: string;
};

type AgencyEnquiryForm = {
  name: string;
  email: string;
  phone: string;
  message: string;
  consentAccepted: boolean;
  website: string;
};

const emptyForm = (): AgencyEnquiryForm => ({
  name: '',
  email: '',
  phone: '',
  message: '',
  consentAccepted: false,
  website: '',
});

const AGENCY_ENQUIRY_INTENTS = [
  ['general', 'General enquiry'],
  ['buying', 'Buying a property'],
  ['selling', 'Selling a property'],
  ['renting', 'Renting a property'],
  ['letting', 'Letting a property'],
] as const;

/**
 * Public agency-level enquiry. The server verifies the agency is verified and
 * commercially entitled before routing this lead into the agency's own CRM.
 */
export function AgencyProfileEnquiryDialog({
  agencyId,
  agencyName,
  open,
  onOpenChange,
  onSubmitted,
  presentation = 'dialog',
  initialMessage,
  initialIntent = 'general',
  sourceSurface = 'agency_profile_enquiry',
  leadSource = 'agency_profile',
}: AgencyProfileEnquiryDialogProps) {
  const inline = presentation === 'inline';
  const fieldPrefix = useId();
  const Header = inline ? 'header' : DialogHeader;
  const Title = inline ? 'h3' : DialogTitle;
  const Description = inline ? 'p' : DialogDescription;
  const [form, setForm] = useState<AgencyEnquiryForm>(emptyForm);
  const [intent, setIntent] = useState<AgencyEnquiryIntent>('general');
  const [captureRequestId, setCaptureRequestId] = useState(() => createLeadCaptureRequestId());
  const [acknowledgement, setAcknowledgement] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm({ ...emptyForm(), message: initialMessage ?? '' });
    setIntent(initialIntent);
    setCaptureRequestId(createLeadCaptureRequestId());
    setAcknowledgement(null);
    setSubmissionError(null);
    // initialMessage is read at open time only; changing it while the
    // dialog is open must not discard what the visitor typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, agencyId]);

  const createLeadMutation = trpc.leads.create.useMutation({
    onSuccess: result => {
      const message = publicLeadCaptureAcknowledgement(
        result,
        `Your enquiry has been sent to ${agencyName}. The agency can now follow up from its Property Listify workspace.`,
      );
      setAcknowledgement(message);
      setSubmissionError(null);
      onSubmitted?.();
      toast.success(message);
    },
    onError: error => {
      const code = String(error.data?.code || '');
      const message =
        code === 'TOO_MANY_REQUESTS'
          ? 'Too many enquiries were submitted from this connection. Please wait a minute and try again.'
          : code === 'NOT_FOUND'
            ? 'This agency is not currently accepting new enquiries. You can still browse other Property Listify agencies.'
            : code === 'BAD_REQUEST'
              ? 'Please check your details and try again.'
              : 'We could not save your enquiry. Your details are still here, so you can try again.';
      setSubmissionError(message);
      toast.error(message);
    },
  });

  const update = <K extends keyof AgencyEnquiryForm>(field: K, value: AgencyEnquiryForm[K]) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createLeadMutation.isPending) return;

    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      const message = 'Please complete your name, email address and message.';
      setSubmissionError(message);
      toast.error(message);
      return;
    }

    const phoneError = agentProfilePhoneError(form.phone);
    if (phoneError) {
      setSubmissionError(phoneError);
      toast.error(phoneError);
      return;
    }

    if (!form.consentAccepted) {
      const message = 'Please agree to be contacted about this enquiry.';
      setSubmissionError(message);
      toast.error(message);
      return;
    }

    setSubmissionError(null);
    const intentLabel =
      AGENCY_ENQUIRY_INTENTS.find(([value]) => value === intent)?.[1] ?? 'General enquiry';
    const enquiryMessage =
      intent === 'general'
        ? form.message.trim()
        : `Enquiry type: ${intentLabel}\n\n${form.message.trim()}`;
    createLeadMutation.mutate({
      agencyId,
      name: form.name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      message: enquiryMessage,
      leadType: 'inquiry',
      source: 'agency_profile',
      sourceSurface,
      leadSource,
      website: form.website,
      captureRequestId,
      consent: publicLeadConsent(
        inline ? 'agency_profile_enquiry_inline' : 'agency_profile_enquiry_dialog',
      ),
    });
  };

  const content = (
    <>
      {acknowledgement ? (
        <div className="space-y-5 py-2" role="status" aria-live="polite">
          <Header>
            <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <Title>Enquiry received</Title>
            <Description className="text-sm leading-6 text-slate-600">
              {acknowledgement}
            </Description>
          </Header>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-600">
            Property Listify has recorded your enquiry against {agencyName}&rsquo;s public agency
            profile so the team can continue the conversation in its workspace.
          </div>
          <Button
            type="button"
            className="w-full"
            onClick={() => {
              if (inline) {
                setForm(emptyForm());
                setCaptureRequestId(createLeadCaptureRequestId());
                setAcknowledgement(null);
              } else onOpenChange(false);
            }}
          >
            {inline ? 'Send another enquiry' : 'Done'}
          </Button>
        </div>
      ) : (
        <>
          <Header>
            <Title>{inline ? `Message ${agencyName}` : `Send an enquiry to ${agencyName}`}</Title>
            <Description className="leading-6">
              Your enquiry goes directly to {agencyName}&rsquo;s Property Listify agency workspace.
              The team can use it to follow up and help with your property plans.
            </Description>
          </Header>

          <form onSubmit={handleSubmit} className="agency-profile-enquiry-form mt-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor={`${fieldPrefix}-name`}>
                Your name <span className="text-destructive">*</span>
              </Label>
              <Input
                id={`${fieldPrefix}-name`}
                value={form.name}
                onChange={event => update('name', event.target.value)}
                placeholder="Your full name"
                maxLength={200}
                autoComplete="name"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${fieldPrefix}-phone`}>
                Phone number <span className="text-destructive">*</span>
              </Label>
              <Input
                id={`${fieldPrefix}-phone`}
                type="tel"
                value={form.phone}
                onChange={event => update('phone', event.target.value)}
                placeholder="082 123 4567"
                maxLength={50}
                autoComplete="tel"
                required
                aria-invalid={!!submissionError && !!agentProfilePhoneError(form.phone)}
                aria-describedby={`${fieldPrefix}-phone-help`}
              />
              <p id={`${fieldPrefix}-phone-help`} className="text-xs text-slate-500">
                The agency can use this number to follow up about your enquiry.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${fieldPrefix}-email`}>
                Email address <span className="text-destructive">*</span>
              </Label>
              <Input
                id={`${fieldPrefix}-email`}
                type="email"
                value={form.email}
                onChange={event => update('email', event.target.value)}
                placeholder="you@example.com"
                maxLength={320}
                autoComplete="email"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${fieldPrefix}-intent`}>What can the agency help with?</Label>
              <select
                id={`${fieldPrefix}-intent`}
                value={intent}
                onChange={event => setIntent(event.target.value as AgencyEnquiryIntent)}
                className="flex min-h-[40px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-slate-900 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                {AGENCY_ENQUIRY_INTENTS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor={`${fieldPrefix}-message`}>
                Message <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id={`${fieldPrefix}-message`}
                value={form.message}
                onChange={event => update('message', event.target.value)}
                placeholder={`Tell ${agencyName} a little about what you are looking for…`}
                maxLength={5000}
                rows={5}
                required
              />
            </div>

            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
              <Label htmlFor={`${fieldPrefix}-website`}>Website</Label>
              <Input
                id={`${fieldPrefix}-website`}
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={event => update('website', event.target.value)}
              />
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Checkbox
                id={`${fieldPrefix}-consent`}
                checked={form.consentAccepted}
                onCheckedChange={checked => update('consentAccepted', checked === true)}
              />
              <Label
                htmlFor={`${fieldPrefix}-consent`}
                className="text-xs leading-5 text-slate-600"
              >
                I agree to be contacted about this enquiry. See our{' '}
                <a
                  className="text-primary underline"
                  href="/legal/privacy"
                  target="_blank"
                  rel="noreferrer"
                >
                  Privacy Notice
                </a>
                .
              </Label>
            </div>

            {submissionError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-800"
              >
                {submissionError}
              </div>
            )}

            <div className="flex gap-2 pt-2">
              {!inline && (
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  disabled={createLeadMutation.isPending}
                  onClick={() => onOpenChange(false)}
                >
                  Not now
                </Button>
              )}
              <Button type="submit" className="flex-1" disabled={createLeadMutation.isPending}>
                {createLeadMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending…
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Send enquiry
                  </>
                )}
              </Button>
            </div>
          </form>
        </>
      )}
    </>
  );

  if (inline)
    return (
      <div className="agency-referral-inline" data-testid="agency-profile-enquiry-inline">
        {content}
      </div>
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-1rem)] overflow-y-auto p-4 sm:max-w-[520px] sm:p-6"
        data-testid="agency-profile-enquiry-dialog"
      >
        {content}
      </DialogContent>
    </Dialog>
  );
}
