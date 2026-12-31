import { Link } from 'wouter';
import { PlaceDataAttribution } from '@/components/PlaceDataAttribution';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Facebook,
  Twitter,
  MessageCircle,
  Linkedin,
  Mail,
  Phone,
  MapPin,
  Send,
} from 'lucide-react';
import { isHomepageHeroJourneyEnabled } from '@/lib/publicNavigation';
import {
  SUPPORT_EMAIL,
  SUPPORT_PHONE_DISPLAY,
  SUPPORT_PHONE_TEL_HREF,
  SUPPORT_WHATSAPP_URL,
} from '@shared/supportContact';

export function Footer({
  showUnconfiguredSocialLinks = true,
  showNewsletter = true,
}: {
  showUnconfiguredSocialLinks?: boolean;
  showNewsletter?: boolean;
} = {}) {
  return (
    <footer className="bg-slate-900 text-slate-300 pt-16 pb-8">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 mb-12">
          {/* Brand Column */}
          <div className="space-y-6">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center">
                <span className="text-white font-bold text-xl">P</span>
              </div>
              <span className="text-2xl font-bold text-white">Property Listify</span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              A clearer way to buy, rent and discover property across South Africa.
            </p>
            <div className="flex gap-4">
              <a
                href="https://www.facebook.com/profile.php?id=61584910410092"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Property Listify on Facebook"
                className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center hover:bg-blue-600 hover:text-white transition-all"
              >
                <Facebook className="h-5 w-5" />
              </a>
              {showUnconfiguredSocialLinks ? (
                <a
                  href="#"
                  aria-label="Property Listify on X"
                  className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center hover:bg-blue-400 hover:text-white transition-all"
                >
                  <Twitter className="h-5 w-5" />
                </a>
              ) : null}
              <a
                href={SUPPORT_WHATSAPP_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Property Listify on WhatsApp"
                className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center hover:bg-green-600 hover:text-white transition-all"
              >
                <MessageCircle className="h-5 w-5" />
              </a>
              {showUnconfiguredSocialLinks ? (
                <a
                  href="#"
                  aria-label="Property Listify on LinkedIn"
                  className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center hover:bg-blue-700 hover:text-white transition-all"
                >
                  <Linkedin className="h-5 w-5" />
                </a>
              ) : null}
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="text-white font-bold text-lg mb-6">Quick Links</h3>
            <ul className="space-y-4">
              <li>
                <Link
                  href="/"
                  className="hover:text-white transition-colors flex items-center gap-2"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                  Home
                </Link>
              </li>
              <li>
                <Link
                  href="/property-for-sale"
                  className="hover:text-white transition-colors flex items-center gap-2"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                  Search properties
                </Link>
              </li>
              {isHomepageHeroJourneyEnabled('developments') ? (
                <li>
                  <Link
                    href="/new-developments"
                    className="hover:text-white transition-colors flex items-center gap-2"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                    New developments
                  </Link>
                </li>
              ) : null}
              <li>
                <Link
                  href="/advertise"
                  className="hover:text-white transition-colors flex items-center gap-2"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                  Advertise / List Property
                </Link>
              </li>
            </ul>
          </div>

          {/* Locations */}
          <div>
            <h3 className="text-white font-bold text-lg mb-6">Popular Locations</h3>
            <ul className="space-y-4">
              <li>
                <Link href="/south-africa" className="hover:text-white transition-colors">
                  Browse all locations
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact & Newsletter */}
          <div>
            <h3 className="text-white font-bold text-lg mb-6">Contact Us</h3>
            <ul className="space-y-4 mb-8">
              <li className="flex items-start gap-3">
                <MapPin className="h-5 w-5 text-blue-500 flex-shrink-0 mt-1" />
                <span>South Africa · online support</span>
              </li>
              <li className="flex items-center gap-3">
                <Phone className="h-5 w-5 text-blue-500 flex-shrink-0" />
                <span>
                  <a href={SUPPORT_PHONE_TEL_HREF} className="hover:text-white transition-colors">
                    {SUPPORT_PHONE_DISPLAY}
                  </a>{' '}
                  (call or{' '}
                  <a
                    href={SUPPORT_WHATSAPP_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-white transition-colors"
                  >
                    WhatsApp
                  </a>
                  )
                </span>
              </li>
              <li className="flex items-center gap-3">
                <Mail className="h-5 w-5 text-blue-500 flex-shrink-0" />
                <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-white transition-colors">
                  {SUPPORT_EMAIL}
                </a>
              </li>
            </ul>

            {showNewsletter ? (
              <>
                <h4 className="text-white font-semibold mb-3">Subscribe to our newsletter</h4>
                <div className="flex gap-2">
                  <Input
                    placeholder="Enter your email"
                    className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-500 focus-visible:ring-blue-500"
                  />
                  <Button
                    size="icon"
                    aria-label="Subscribe to newsletter"
                    className="bg-blue-600 hover:bg-blue-700 shrink-0"
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        </div>

        <PlaceDataAttribution className="mb-4 text-center md:text-left" />

        <div className="pt-8 border-t border-slate-800 text-center md:text-left flex flex-col md:flex-row justify-between items-center gap-4">
          <p>© 2026 Property Listify. All rights reserved.</p>
          <div className="flex gap-6 text-sm">
            <Link href="/legal/privacy" className="hover:text-white transition-colors">
              Privacy Policy
            </Link>
            <Link href="/legal/terms" className="hover:text-white transition-colors">
              Terms of Service
            </Link>
            <Link href="/legal/cookies" className="hover:text-white transition-colors">
              Cookie Policy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
