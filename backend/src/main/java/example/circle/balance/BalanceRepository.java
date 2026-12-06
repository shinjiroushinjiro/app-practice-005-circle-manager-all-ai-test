package example.circle.balance;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** 経費と初期残高の読み書き（SQL は名前つきの値だけを使う） */
@Repository
public class BalanceRepository {

	private static final String COLUMNS = "id, reservation_id, spent_on, category, amount, memo, version";

	private final JdbcClient jdbc;

	public BalanceRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	private static Expense map(java.sql.ResultSet rs) throws java.sql.SQLException {
		long reservationId = rs.getLong("reservation_id");
		Long linked = rs.wasNull() ? null : reservationId; // wasNull は、直前に読んだ列について答える（間に別の列を読まない）
		return new Expense(rs.getLong("id"), linked,
				rs.getObject("spent_on", LocalDate.class), ExpenseCategory.valueOf(rs.getString("category")),
				rs.getInt("amount"), rs.getString("memo"), rs.getInt("version"));
	}

	/** その月の経費（日付の順、同じ日は登録の順） */
	public List<Expense> listMonth(YearMonth month) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM expenses WHERE spent_on >= :from AND spent_on < :to"
				+ " ORDER BY spent_on, id")
			.param("from", month.atDay(1))
			.param("to", month.plusMonths(1).atDay(1))
			.query((rs, n) -> map(rs))
			.list();
	}

	public Optional<Expense> find(long id) {
		return jdbc.sql("SELECT " + COLUMNS + " FROM expenses WHERE id = :id")
			.param("id", id)
			.query((rs, n) -> map(rs))
			.optional();
	}

	public Expense insert(Long reservationId, LocalDate spentOn, ExpenseCategory category, int amount, String memo) {
		return jdbc.sql("INSERT INTO expenses (reservation_id, spent_on, category, amount, memo)"
				+ " VALUES (:reservationId, :spentOn, :category, :amount, :memo) RETURNING " + COLUMNS)
			.param("reservationId", reservationId)
			.param("spentOn", spentOn)
			.param("category", category.name())
			.param("amount", amount)
			.param("memo", memo)
			.query((rs, n) -> map(rs))
			.single();
	}

	/** 版の番号が合うときだけ直す。直せなかったら空（他の画面で直された・消された） */
	public Optional<Expense> update(long id, LocalDate spentOn, ExpenseCategory category, int amount, String memo,
			int version) {
		return jdbc.sql("UPDATE expenses SET spent_on = :spentOn, category = :category, amount = :amount, memo = :memo,"
				+ " version = version + 1 WHERE id = :id AND version = :version RETURNING " + COLUMNS)
			.param("spentOn", spentOn)
			.param("category", category.name())
			.param("amount", amount)
			.param("memo", memo)
			.param("id", id)
			.param("version", version)
			.query((rs, n) -> map(rs))
			.optional();
	}

	public boolean delete(long id) {
		return jdbc.sql("DELETE FROM expenses WHERE id = :id").param("id", id).update() > 0;
	}

	public boolean hasExpenseForReservation(long reservationId) {
		return jdbc.sql("SELECT EXISTS (SELECT 1 FROM expenses WHERE reservation_id = :id)")
			.param("id", reservationId)
			.query(Boolean.class)
			.single();
	}

	/** 予約の状態。予約が無ければ空 */
	public Optional<String> reservationStatus(long reservationId) {
		return jdbc.sql("SELECT status FROM reservations WHERE id = :id AND owner = 'OWN'")
			.param("id", reservationId)
			.query(String.class)
			.optional();
	}

	/**
	 * 予約の行に、排他の鍵をかける。同じ予約の「経費に入れる」が同時に届いても、1 つずつ順に処理して、
	 * 2 つ目が「もう入れてあります」を見られるようにする（共有の鍵は、お互いを待たないので足りない。レビューの指摘）。
	 * 予約の状態が、登録の途中で変わることも防ぐ。
	 */
	public Optional<String> reservationStatusForUpdate(long reservationId) {
		return jdbc.sql("SELECT status FROM reservations WHERE id = :id AND owner = 'OWN' FOR UPDATE")
			.param("id", reservationId)
			.query(String.class)
			.optional();
	}

	/** 会費の収入の、月ごとの合計（受け取った日の月。E-3・D-5） */
	public Map<YearMonth, Long> incomeByMonth() {
		Map<YearMonth, Long> out = new HashMap<>();
		jdbc.sql("SELECT date_trunc('month', received_on::timestamp)::date AS m, sum(amount) AS total FROM fee_payments GROUP BY 1")
			.query((rs, n) -> out.put(YearMonth.from(rs.getObject("m", LocalDate.class)), rs.getLong("total")))
			.list();
		return out;
	}

	/** 経費の、月ごと・区分ごとの合計 */
	public Map<YearMonth, Map<ExpenseCategory, Long>> expenseByMonth() {
		Map<YearMonth, Map<ExpenseCategory, Long>> out = new HashMap<>();
		jdbc.sql("SELECT date_trunc('month', spent_on::timestamp)::date AS m, category, sum(amount) AS total FROM expenses"
				+ " GROUP BY 1, 2")
			.query((rs, n) -> out.computeIfAbsent(YearMonth.from(rs.getObject("m", LocalDate.class)),
					k -> new EnumMap<>(ExpenseCategory.class))
				.put(ExpenseCategory.valueOf(rs.getString("category")), rs.getLong("total")))
			.list();
		return out;
	}

	/**
	 * 「初期残高の月」と「それより前の記録」の確かめを、1 つずつ順に行うための鍵（取引の終わりまで）。
	 * 初期残高を動かす操作と、会費・経費を足す操作が同時に届くと、お互いの書きかけが見えず、両方が通ってしまうため
	 * （残高が未登録の時は鍵をかける行が無いので、行ではなく番号の鍵を使う）。
	 */
	public void lockOpeningCheck() {
		jdbc.sql("SELECT pg_advisory_xact_lock(81)").query((rs, n) -> 1).single();
	}

	public OpeningBalance opening() {
		return jdbc.sql("SELECT start_month, amount, version FROM opening_balance WHERE id = 1")
			.query((rs, n) -> OpeningBalance.of(YearMonth.from(rs.getObject("start_month", LocalDate.class)),
					rs.getInt("amount"), rs.getInt("version")))
			.optional()
			.orElseGet(OpeningBalance::none);
	}

	/** 初めての登録。すでにあれば入らない（false。同時に 2 つ届いても、1 行だけの決まりで 1 つだけ入る） */
	public boolean insertOpening(YearMonth startMonth, int amount) {
		return jdbc.sql("INSERT INTO opening_balance (id, start_month, amount) VALUES (1, :month, :amount)"
				+ " ON CONFLICT (id) DO NOTHING")
			.param("month", startMonth.atDay(1))
			.param("amount", amount)
			.update() > 0;
	}

	public Optional<OpeningBalance> updateOpening(YearMonth startMonth, int amount, int version) {
		return jdbc.sql("UPDATE opening_balance SET start_month = :month, amount = :amount, version = version + 1"
				+ " WHERE id = 1 AND version = :version RETURNING start_month, amount, version")
			.param("month", startMonth.atDay(1))
			.param("amount", amount)
			.param("version", version)
			.query((rs, n) -> OpeningBalance.of(YearMonth.from(rs.getObject("start_month", LocalDate.class)),
					rs.getInt("amount"), rs.getInt("version")))
			.optional();
	}

	/** すでにある会費（受け取った日）・経費（日付）の、一番古い日。どちらも無ければ空 */
	public Optional<LocalDate> earliestRecord() {
		return jdbc.sql("SELECT least((SELECT min(received_on) FROM fee_payments), (SELECT min(spent_on) FROM expenses))")
			.query((rs, n) -> Optional.ofNullable(rs.getObject(1, LocalDate.class)))
			.single();
	}

}
