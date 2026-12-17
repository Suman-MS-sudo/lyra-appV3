import { NextRequest } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { successResponse, errorResponse } from '@/lib/api-helpers';

export async function GET(request: NextRequest) {
  console.log('🔍 [GET /api/get-machine-id-from-mac] Request received');
  try {
    const searchParams = request.nextUrl.searchParams;
    const mac = searchParams.get('mac');
    const firmware = searchParams.get('firmware');
    
    console.log('🔍 MAC:', mac, 'Firmware:', firmware);

    if (!mac) {
      console.log('❌ No MAC provided');
      return errorResponse('MAC address is required', 'INVALID_MAC', 400);
    }

    // Use service role to bypass RLS for machine lookup
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false
        }
      }
    );

    // Look up machine by MAC address. Admins type the MAC into a free-text form field with
    // either ':' or '-' separators and inconsistent case, so compare on a normalized form
    // (hex digits only, uppercased) instead of an exact string match.
    const normalizedMac = mac.toUpperCase().replace(/[^0-9A-F]/g, '');

    const { data: machines, error } = await supabase
      .from('vending_machines')
      .select('id, machine_id, name, mac_id, device_secret, updated_at')
      .order('updated_at', { ascending: false });

    const machine = machines?.find(
      (m) => m.mac_id && m.mac_id.toUpperCase().replace(/[^0-9A-F]/g, '') === normalizedMac
    );

    if (error || !machine) {
      console.log('❌ Machine not found');
      return errorResponse('Machine not found', 'MACHINE_NOT_FOUND', 404);
    }

    // Update firmware version only (don't update last_ping - that's done by /api/machine-ping)
    if (firmware) {
      await supabase
        .from('vending_machines')
        .update({ 
          firmware_version: firmware
        })
        .eq('id', machine.id);
    }

    console.log('✅ Returning machine UUID:', machine.id, 'Machine ID:', machine.machine_id);
    return successResponse({
      machine_id: machine.id, // Return UUID, not machine_id string
      machine_name: machine.name,
      device_secret: machine.device_secret, // Used to authenticate OTA status-report calls
      // Used by display firmware (IOT_single_NEW_display) to draw the payment
      // QR on-device and to poll /api/payment_success with the MAC exactly as
      // stored (that route matches mac_id with ilike, not a normalized form).
      // Older firmware ignores these extra fields.
      machine_code: machine.machine_id,
      mac_id: machine.mac_id,
      qr_url: machine.machine_id
        ? `https://lyra-app.co.in/?value=${encodeURIComponent(machine.machine_id)}`
        : null,
    });
  } catch (error) {
    console.error('❌ Error fetching machine info:', error);
    return errorResponse('Internal server error', 'INTERNAL_ERROR', 500);
  }
}
