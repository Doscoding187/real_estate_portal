import { useState } from 'react';
import {
  ArrowUpRight,
  Clock3,
  Copy,
  Edit,
  Eye,
  Home,
  MapPin,
  MessageSquare,
  MoreHorizontal,
  Trash2,
} from 'lucide-react';
import { PROPERTY_FACT_ICONS } from '@/components/icons/propertyFactIcons';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ListingReviewFeedback } from '@/components/listing-wizard/ListingReviewFeedback';
import { withApiBase } from '@/lib/mediaUtils';
import { cn, formatCurrency } from '@/lib/utils';
import { panel } from './today/styles';

export interface InventoryListing {
  id: number;
  listingId: number | null;
  title: string;
  action?: string | null;
  listingType?: string | null;
  address?: string | null;
  city?: string | null;
  suburb?: string | null;
  province?: string | null;
  price?: number | string | null;
  bedrooms?: number | string | null;
  bathrooms?: number | string | null;
  houseAreaM2?: number | string | null;
  erfSizeM2?: number | string | null;
  primaryImage?: string | null;
  status?: string | null;
  approvalStatus?: string | null;
  enquiries?: number | null;
  rejectionReasons?: unknown;
  rejectionReason?: string | null;
  rejectionNote?: string | null;
  newEnquiries?: number;
}

const statuses: Record<string, { label: string; style: string }> = {
  pending: { label: 'Pending review', style: 'bg-amber-50 text-amber-800 border-amber-200' },
  pending_review: { label: 'Pending review', style: 'bg-amber-50 text-amber-800 border-amber-200' },
  available: { label: 'Live', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  published: { label: 'Live', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  active: { label: 'Live', style: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  approved: { label: 'Approved · unpublished', style: 'bg-blue-50 text-blue-800 border-blue-200' },
  rejected: { label: 'Changes needed', style: 'bg-rose-50 text-rose-800 border-rose-200' },
  sold: { label: 'Sold', style: 'bg-slate-100 text-slate-700 border-slate-300' },
  rented: { label: 'Let', style: 'bg-slate-100 text-slate-700 border-slate-300' },
  archived: { label: 'Unpublished', style: 'bg-slate-50 text-slate-600 border-slate-200' },
};

export type ListingLifecycleAction = 'sold' | 'let' | 'unpublish' | 'republish';

export const lifecycleCopy: Record<
  ListingLifecycleAction,
  { menu: string; title: string; description: string; confirm: string }
> = {
  sold: {
    menu: 'Mark as sold',
    title: 'Mark this listing as sold?',
    description:
      'It will be removed from search and public pages and will no longer accept enquiries. Its link will show that the home is sold.',
    confirm: 'Mark as sold',
  },
  let: {
    menu: 'Mark as let',
    title: 'Mark this listing as let?',
    description:
      'It will be removed from search and public pages and will no longer accept enquiries. Its link will show that the home is let.',
    confirm: 'Mark as let',
  },
  unpublish: {
    menu: 'Unpublish',
    title: 'Unpublish this listing?',
    description:
      'It will be hidden everywhere publicly and will no longer accept enquiries. You can republish it later; it then goes through review again.',
    confirm: 'Unpublish',
  },
  republish: {
    menu: 'Republish',
    title: 'Republish this listing?',
    description: 'It will be submitted for review again and stays private until it is approved.',
    confirm: 'Republish',
  },
};

export function AgentListingInventoryCard({
  listing,
  view,
  onEdit,
  onDelete,
  onView,
  onLeads,
  onCopyLink,
  highlighted,
  busy,
  editUnavailableLabel,
  servicesReferral,
  onLifecycle,
}: {
  listing: InventoryListing;
  view: 'list' | 'grid';
  onEdit?: () => void;
  onDelete?: () => void;
  onView?: () => void;
  onLeads?: () => void;
  onCopyLink?: () => void;
  highlighted?: boolean;
  busy?: boolean;
  /** Called after the lister confirms Sold / Let / Unpublish / Republish. */
  onLifecycle?: (action: ListingLifecycleAction) => void;
  editUnavailableLabel?: string;
  /**
   * The agent-to-Services referral for this listing. It is supplied by the
   * caller so the listing context that the Services server validates stays
   * owned by the workspace that owns the listing.
   */
  servicesReferral?: React.ReactNode;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const status = String(listing.status || 'draft').toLowerCase();
  const isPending = status === 'pending' || status === 'pending_review';
  const isRejected = status === 'rejected' || listing.approvalStatus === 'rejected';
  const isDraft = status === 'draft';
  const isLive = ['available', 'published', 'active'].includes(status);
  const [pendingAction, setPendingAction] = useState<ListingLifecycleAction | null>(null);
  const isRentListing = listing.action === 'rent' || listing.listingType === 'rent';
  const lifecycleActions: ListingLifecycleAction[] = !onLifecycle
    ? []
    : isLive
      ? [isRentListing ? 'let' : 'sold', 'unpublish']
      : status === 'sold' || status === 'rented'
        ? ['unpublish']
        : status === 'archived'
          ? ['republish']
          : [];
  const badge = statuses[status] ?? {
    label: status === 'draft' ? 'Draft' : 'Status unavailable',
    style: 'bg-slate-50 text-slate-600 border-slate-200',
  };
  const location = [
    ...new Set([listing.address, listing.suburb, listing.city].filter(Boolean)),
  ].join(', ');
  const image = withApiBase(listing.primaryImage);
  const price = Number(listing.price);
  const isRental = listing.action === 'rent' || listing.listingType === 'rent';
  const grid = view === 'grid';
  return (
    <article
      aria-label={listing.title || 'Untitled listing'}
      className={cn(
        panel,
        'overflow-hidden transition-shadow hover:shadow-md',
        highlighted && 'ring-2 ring-primary/40',
        grid ? 'flex flex-col' : 'p-3 sm:p-4',
      )}
    >
      <div
        className={cn(
          grid
            ? 'flex h-full flex-col'
            : cn('flex flex-wrap items-center gap-3 xl:gap-4', !isRejected && 'xl:flex-nowrap'),
        )}
      >
        <div
          className={cn(
            'relative shrink-0 overflow-hidden bg-slate-100',
            grid ? 'h-44 w-full' : 'h-24 w-24 rounded-xl sm:h-28 sm:w-40',
          )}
        >
          {image && failedImage !== image ? (
            <img
              src={image}
              alt={listing.title}
              loading="lazy"
              className="h-full w-full object-cover"
              onError={() => setFailedImage(image)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-slate-400">
              <Home className="h-7 w-7" />
              <span className="text-xs">No photo</span>
            </div>
          )}
        </div>
        <div className={cn('min-w-0 flex-1', grid ? 'p-4 pb-3' : 'basis-40')}>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <Badge className={cn('border font-medium hover:bg-inherit', badge.style)}>
              {badge.label}
            </Badge>
            {listing.listingId == null
              ? `Property #${listing.id}`
              : `Listing #${listing.listingId}`}
          </div>
          <h2
            className="line-clamp-2 text-[15px] font-semibold leading-snug text-slate-900"
            title={listing.title}
          >
            {isLive && onView ? (
              <button
                type="button"
                onClick={onView}
                className="text-left hover:text-primary hover:underline"
              >
                {listing.title || 'Untitled listing'}{' '}
                <ArrowUpRight aria-hidden size={14} className="inline text-primary" />
              </button>
            ) : (
              listing.title || 'Untitled listing'
            )}
          </h2>
          <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="line-clamp-1" title={location}>
              {location || 'Location not set'}
            </span>
          </p>
          <div
            className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600"
            aria-label="Property details"
          >
            {Number(listing.houseAreaM2) > 0 && (
              <span
                className="inline-flex items-center gap-1"
                aria-label={`Floor size ${listing.houseAreaM2} square metres`}
              >
                <PROPERTY_FACT_ICONS.residentialSize
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                {Number(listing.houseAreaM2).toLocaleString('en-ZA')} m² floor
              </span>
            )}
            {Number(listing.bedrooms) > 0 && (
              <span
                className="inline-flex items-center gap-1"
                aria-label={`${listing.bedrooms} bedrooms`}
              >
                <PROPERTY_FACT_ICONS.bedrooms
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                {listing.bedrooms} {Number(listing.bedrooms) === 1 ? 'bed' : 'beds'}
              </span>
            )}
            {Number(listing.bathrooms) > 0 && (
              <span
                className="inline-flex items-center gap-1"
                aria-label={`${listing.bathrooms} bathrooms`}
              >
                <PROPERTY_FACT_ICONS.bathrooms
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                {listing.bathrooms} {Number(listing.bathrooms) === 1 ? 'bath' : 'baths'}
              </span>
            )}
            {Number(listing.erfSizeM2) > 0 && (
              <span
                className="inline-flex items-center gap-1"
                aria-label={`Erf or yard size ${listing.erfSizeM2} square metres`}
              >
                <PROPERTY_FACT_ICONS.landSize
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                {Number(listing.erfSizeM2).toLocaleString('en-ZA')} m² erf/yard
              </span>
            )}
          </div>
          {isDraft && (
            <p className="mt-2 text-xs text-slate-600">
              Private draft · Continue where you left off
            </p>
          )}
          {!onEdit && editUnavailableLabel && (
            <p className="mt-2 text-xs text-slate-500">{editUnavailableLabel}</p>
          )}
          {servicesReferral}
        </div>
        <div
          className={cn(
            'flex min-w-0 flex-wrap items-center justify-between gap-2',
            grid ? 'mt-auto px-4 pb-3' : 'w-full sm:w-auto sm:flex-col sm:items-start xl:w-44',
          )}
        >
          <p className="whitespace-nowrap text-base font-semibold text-slate-900">
            {Number.isFinite(price) && price > 0 ? formatCurrency(price) : 'Price not set'}
            {isRental && price > 0 && (
              <span className="ml-1 text-xs font-normal text-slate-500">/ month</span>
            )}
          </p>
          {onLeads && (
            <button
              type="button"
              onClick={onLeads}
              className="inline-flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[13px] font-medium text-primary hover:bg-blue-100"
            >
              <MessageSquare size={14} />
              {listing.enquiries == null ? (
                'Open CRM'
              ) : (
                <span>
                  {listing.enquiries} {listing.enquiries === 1 ? 'enquiry' : 'enquiries'}
                </span>
              )}
              {!!listing.newEnquiries && (
                <span className="rounded-md bg-primary px-1.5 py-0.5 text-[11px] text-white">
                  {listing.newEnquiries} new
                </span>
              )}
            </button>
          )}
        </div>
        {isRejected && (
          <ListingReviewFeedback
            listing={listing}
            className={grid ? 'mx-4 mb-3' : 'w-full md:order-last'}
          />
        )}
        <div
          className={cn(
            'flex shrink-0 items-center gap-2',
            grid
              ? 'border-t border-slate-100 px-4 py-3'
              : 'w-full border-t border-slate-100 pt-3 sm:w-auto sm:border-0 sm:pt-0 xl:w-40',
          )}
        >
          <Button
            size="sm"
            variant={isDraft || isRejected ? 'default' : 'outline'}
            className="flex-1 gap-1.5 rounded-lg text-xs"
            disabled={!onEdit || busy}
            onClick={onEdit}
            title={editUnavailableLabel}
          >
            <Edit className="h-3.5 w-3.5" />
            {isRejected ? 'Fix & resubmit' : isDraft ? 'Continue draft' : 'Edit listing'}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 shrink-0"
                disabled={busy}
                aria-label={`More actions for ${listing.title}`}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {isLive && onView && (
                <DropdownMenuItem onSelect={onView}>
                  <Eye className="h-4 w-4" />
                  View public listing
                </DropdownMenuItem>
              )}
              {isLive && onCopyLink && (
                <DropdownMenuItem onSelect={onCopyLink}>
                  <Copy className="size-4" />
                  Copy property link
                </DropdownMenuItem>
              )}
              {lifecycleActions.map(action => (
                <DropdownMenuItem key={action} onSelect={() => setPendingAction(action)}>
                  {lifecycleCopy[action].menu}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem disabled={!onDelete} onSelect={onDelete} variant="destructive">
                <Trash2 className="h-4 w-4" />
                Delete listing
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <AlertDialog
        open={pendingAction !== null}
        onOpenChange={open => {
          if (!open) setPendingAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingAction ? lifecycleCopy[pendingAction].title : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingAction ? lifecycleCopy[pendingAction].description : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => {
                if (pendingAction) onLifecycle?.(pendingAction);
                setPendingAction(null);
              }}
            >
              {pendingAction ? lifecycleCopy[pendingAction].confirm : 'Confirm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {isPending && grid && (
        <p className="flex items-center gap-1.5 border-t border-amber-100 bg-amber-50/50 px-4 py-2 text-[11px] text-amber-800">
          <Clock3 className="h-3.5 w-3.5" />
          Private until approved and published
        </p>
      )}
    </article>
  );
}
