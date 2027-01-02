<?php // Como la de Divi: el rótulo es un H1 y usa una variable de quien la incluye ($commenter).
if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<section id="comment-wrap" data-ambito="<?php echo is_array( $commenter ) ? 'si' : 'no'; ?>">
	<h1 id="comments" class="page_title"><?php echo intval( get_comments_number() ); ?> Comentarios</h1>
	<ol class="commentlist"><?php foreach ( $comments as $c ) { echo '<li>' . $c->comment_content . '</li>'; } ?></ol>
</section>
