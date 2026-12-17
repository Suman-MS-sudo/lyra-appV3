import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';

const PUBLIC_MACHINE_FIELDS = [
  'id',
  'name',
  'machine_id',
  'customer_name',
  'location',
  'status',
  'asset_online',
  'last_ping',
  'rfid_enabled',
  'stock_level',
  'max_capacity',
  'connection_type',
  'wifi_rssi',
] as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ machineId: string }> }
) {
  try {
    const { machineId } = await params;

    // Validate machine ID
    if (!machineId || machineId.trim().length === 0) {
      return NextResponse.json(
        { success: false, error: 'Invalid machine ID' },
        { status: 400 }
      );
    }

    const serviceSupabase = createServiceClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    // Fetch machine details by machine_id (string identifier)
    const { data: machine, error: machineError } = await serviceSupabase
      .from('vending_machines')
      .select('*')
      .eq('machine_id', machineId)
      .single();

    if (machineError || !machine) {
      return NextResponse.json(
        { success: false, error: 'Machine not found' },
        { status: 404 }
      );
    }

    // Check if machine is truly online (last ping within 20 minutes)
    let isOnline = false;
    if (machine.last_ping) {
      const lastPingTime = new Date(machine.last_ping).getTime();
      const now = new Date().getTime();
      const twentyMinutes = 20 * 60 * 1000; // 20 minutes in milliseconds
      isOnline = (now - lastPingTime) < twentyMinutes;
    }

    // Update machine.asset_online with calculated value (for response only, don't persist)
    machine.asset_online = isOnline;

    // NOTE: We do NOT update last_ping here - only /api/machine-ping updates machine status
    // This endpoint is for fetching products, not for machine health updates

    // Fetch products for this machine from machine_products junction table
    const { data: machineProducts, error: productsError } = await serviceSupabase
      .from('machine_products')
      .select(`
        id,
        product_id,
        stock,
        price,
        is_active,
        products (
          id,
          name,
          description,
          image_url,
          price
        )
      `)
      .eq('machine_id', machine.id)
      .eq('is_active', 1)
      .order('created_at', { ascending: true });

    if (productsError) {
      console.error('Error fetching products:', productsError);
    }

    // This endpoint is public (the QR payment page calls it), so only send
    // fields the page actually shows — never device_secret, mac_id, etc.
    const publicMachine = Object.fromEntries(
      PUBLIC_MACHINE_FIELDS.filter((k) => k in machine).map((k) => [k, machine[k]])
    );

    // machine_products.price is null when the machine has no price override:
    // fall back to the product's own price (same rule as the payment routes),
    // otherwise the QR page shows Rs 0 and the Pay button stays disabled.
    const products = (machineProducts || []).map((mp: any) => {
      const product = Array.isArray(mp.products) ? mp.products[0] : mp.products;
      return { ...mp, price: mp.price ?? product?.price ?? null };
    });

    return NextResponse.json({
      success: true,
      machine: publicMachine,
      products,
    });
  } catch (error: any) {
    console.error('Error in machine products API:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
