import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Product } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC, postJournal } from '../common/ledger';
import { lineAmount, optionalMinor, parseMinor, parseQtyScaled, scaledToDecimal } from '../common/money';
import { runSerializable } from '../common/transaction';
import type { AuthUser } from '../common/auth-user';
import type { CreateProductDto } from './products.dto';

export function productDto(p: Product) {
  return {
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    unit: p.unit,
    priceMinor: p.priceMinor.toString(),
    costMinor: p.costMinor.toString(),
    stockQty: p.stockQty.toString(),
    minStock: p.minStock.toString(),
    kalabargEligible: p.kalabargEligible,
    createdAt: p.createdAt,
  };
}

@Injectable()
export class ProductsService {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthUser) {
    const rows = await this.db.product.findMany({
      where: { tenantId: user.tenantId, storeId: user.storeId ?? '__none__', isActive: true },
      orderBy: { name: 'asc' },
    });
    return rows.map(productDto);
  }

  async create(user: AuthUser, dto: CreateProductDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const name = dto.name.trim();
    const barcode = dto.barcode.trim();
    if (!name || !barcode) throw new BadRequestException('نام و بارکد الزامی است.');
    const priceMinor = parseMinor(dto.priceMinor, 'قیمت فروش');
    const costMinor = optionalMinor(dto.costMinor, 'قیمت خرید');
    const openingQty = parseQtyScaled(dto.stockQty ?? '0', 'موجودی اولیه');
    const minStock = parseQtyScaled(dto.minStock ?? '0', 'حداقل موجودی');
    if (openingQty > 0n && costMinor <= 0n) {
      throw new BadRequestException('برای موجودی اولیه، قیمت خرید (بهای تمام‌شده) را وارد کنید.');
    }

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.product.findFirst({
        where: { tenantId, storeId, barcode },
        select: { id: true, isActive: true },
      });
      if (duplicate) {
        throw new ConflictException(
          duplicate.isActive ? 'کالایی با این بارکد از قبل ثبت شده است.' : 'این بارکد برای کالای غیرفعال قبلی ثبت شده است.',
        );
      }

      const product = await tx.product.create({
        data: {
          tenantId,
          storeId,
          name,
          barcode,
          unit: dto.unit?.trim() || 'عدد',
          priceMinor,
          costMinor,
          stockQty: scaledToDecimal(openingQty),
          minStock: scaledToDecimal(minStock),
          kalabargEligible: dto.kalabargEligible ?? true,
        },
      });

      const openingValue = lineAmount(costMinor, openingQty);
      if (openingQty > 0n) {
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            storeId,
            productId: product.id,
            type: 'OPENING',
            qtyDelta: scaledToDecimal(openingQty),
            unitCostMinor: costMinor,
            sourceId: product.id,
          },
        });
        // Opening stock is contributed by the owner: inventory ↑ / capital ↑
        await postJournal(tx, {
          tenantId,
          storeId,
          entryNo: `J-OPEN-${product.id}`,
          description: `ثبت موجودی اولیه ${name}`,
          sourceType: 'OPENING_STOCK',
          sourceId: product.id,
          lines: [
            { accountCode: ACC.INVENTORY, debit: openingValue },
            { accountCode: ACC.CAPITAL, credit: openingValue },
          ],
        });
      }
      return productDto(product);
    });
  }
}
