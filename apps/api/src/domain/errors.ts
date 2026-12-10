// error ของ "กฎธุรกิจ" มี code ที่เครื่องอ่านได้ (โจทย์ต้องการ code เช่น OUT_OF_STOCK)
// วันหลังเราจะแปลงเป็น HTTP response รูปแบบเดียวกันทั้งระบบ
export type DomainErrorCode =
  | 'EMPTY_CART'
  | 'INVALID_QUANTITY'
  | 'INVALID_AMOUNT'
  | 'VOUCHER_MIN_SPEND_NOT_MET'
  | 'INVALID_TRANSITION'
  | 'REASON_REQUIRED'
  | 'PRODUCT_NOT_FOUND'
  | 'VOUCHER_NOT_FOUND'
  | 'VOUCHER_EXHAUSTED'
  | 'PER_ORDER_LIMIT'
  | 'DUPLICATE_ITEM'
  | 'OUT_OF_STOCK'
  | 'PER_CUSTOMER_LIMIT';

export class DomainError extends Error {
  constructor(
    public readonly code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
